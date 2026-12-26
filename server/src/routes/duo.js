import express from 'express';
import { createHash, randomBytes } from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db.js';
import { authMiddleware, isPaidProActive } from '../middleware/auth.js';

const router = express.Router();

const INVITE_TTL_MS = 24 * 60 * 60 * 1000;
const INVITE_CHARSET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

const hashInviteCode = (code) =>
  createHash('sha256').update(String(code || '').trim().toUpperCase()).digest('hex');

const generateInviteCode = () => {
  const bytes = randomBytes(8);
  let out = '';
  for (let i = 0; i < 8; i++) {
    out += INVITE_CHARSET[bytes[i] % INVITE_CHARSET.length];
  }
  return out;
};

const getActiveDuoLinkForUser = (userId) =>
  db.findOne(
    'duoLinks',
    l => l.status === 'active' && (l.ownerUserId === userId || l.partnerUserId === userId)
  );

const canShareInDuo = (link, userId) => {
  if (!link || link.status !== 'active') return true;
  if (link.ownerUserId === userId) return link.ownerShareEnabled !== false;
  if (link.partnerUserId === userId) return link.partnerShareEnabled !== false;
  return false;
};

// GET /api/duo/status - Get current user's Duo link, pending invite, and sharing state
router.get('/status', authMiddleware, (req, res) => {
  const user = db.findOne('users', u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const activeLink = getActiveDuoLinkForUser(user.id);
  const pendingInvite = !activeLink
    ? db.findOne(
      'duoLinks',
      l => l.status === 'pending' && l.ownerUserId === user.id && Date.parse(l.inviteExpiresAt || '') > Date.now()
    )
    : null;

  let partner = null;
  let ownerPlanActive = false;
  if (activeLink) {
    const partnerId = activeLink.ownerUserId === user.id ? activeLink.partnerUserId : activeLink.ownerUserId;
    const partnerUser = db.findOne('users', u => u.id === partnerId);
    const ownerUser = db.findOne('users', u => u.id === activeLink.ownerUserId);
    ownerPlanActive = Boolean(ownerUser && ownerUser.proPlan === 'pro_duo' && isPaidProActive(ownerUser));
    if (partnerUser) {
      partner = {
        id: partnerUser.id,
        name: partnerUser.name || partnerUser.username,
        streak: Number.isFinite(Number(partnerUser.streak)) ? Number(partnerUser.streak) : 0,
        lastAwakeDate: partnerUser.lastAwakeDate || null
      };
    }
  }

  const isOwner = activeLink ? activeLink.ownerUserId === user.id : user.proPlan === 'pro_duo';
  const sharingEnabled = activeLink
    ? (isOwner ? activeLink.ownerShareEnabled !== false : activeLink.partnerShareEnabled !== false)
    : true;
  const partnerSharingEnabled = activeLink
    ? (isOwner ? activeLink.partnerShareEnabled !== false : activeLink.ownerShareEnabled !== false)
    : false;

  res.json({
    linked: Boolean(activeLink),
    role: activeLink ? (isOwner ? 'owner' : 'partner') : null,
    ownerPlanActive,
    canInvite: user.proPlan === 'pro_duo' && isPaidProActive(user) && !activeLink,
    sharingEnabled,
    partnerSharingEnabled,
    partner,
    pendingInvite: pendingInvite
      ? { id: pendingInvite.id, expiresAt: pendingInvite.inviteExpiresAt, createdAt: pendingInvite.createdAt }
      : null
  });
});

// POST /api/duo/invite - Create a single-use expiring Duo invite code (requires active pro_duo)
router.post('/invite', authMiddleware, async (req, res) => {
  const user = db.findOne('users', u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  if (user.proPlan !== 'pro_duo' || !isPaidProActive(user)) {
    return res.status(403).json({
      error: 'An active Aura Duo plan is required to invite a partner.'
    });
  }

  if (getActiveDuoLinkForUser(user.id)) {
    return res.status(409).json({
      error: 'Your account already has an active Duo partner. Unlink first to invite someone else.'
    });
  }

  const code = generateInviteCode();
  const codeHash = hashInviteCode(code);
  const nowIso = new Date().toISOString();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString();

  await db.mutate(data => {
    if (!data.duoLinks) data.duoLinks = [];
    // Revoke any older unused pending invites from this owner
    data.duoLinks = data.duoLinks.map(l =>
      l.status === 'pending' && l.ownerUserId === user.id
        ? { ...l, status: 'revoked', revokedAt: nowIso, inviteCodeHash: null }
        : l
    );
    data.duoLinks.push({
      id: uuidv4(),
      ownerUserId: user.id,
      partnerUserId: null,
      inviteCodeHash: codeHash,
      inviteExpiresAt: expiresAt,
      status: 'pending',
      ownerShareEnabled: true,
      partnerShareEnabled: true,
      createdAt: nowIso,
      acceptedAt: null,
      revokedAt: null
    });
  });

  res.status(201).json({
    code,
    expiresAt,
    message: 'Single-use Duo invite code created. Share it privately with your partner.'
  });
});

// POST /api/duo/accept - Partner accepts a single-use expiring Duo invite code
router.post('/accept', authMiddleware, async (req, res) => {
  const rawCode = String(req.body?.code || '').trim().toUpperCase();
  if (!rawCode || rawCode.length < 6) {
    return res.status(400).json({ error: 'Please enter a valid Duo invite code.' });
  }

  const partner = db.findOne('users', u => u.id === req.user.id);
  if (!partner) return res.status(404).json({ error: 'User not found' });

  if (getActiveDuoLinkForUser(partner.id)) {
    return res.status(409).json({ error: 'Your account is already in an active Duo link.' });
  }

  const codeHash = hashInviteCode(rawCode);
  const link = db.findOne(
    'duoLinks',
    l => l.status === 'pending' && l.inviteCodeHash === codeHash
  );

  if (!link) {
    return res.status(404).json({ error: 'Invite code is invalid or has already been used.' });
  }

  if (Date.parse(link.inviteExpiresAt || '') <= Date.now()) {
    await db.update('duoLinks', l => l.id === link.id, {
      status: 'revoked',
      inviteCodeHash: null,
      revokedAt: new Date().toISOString()
    });
    return res.status(410).json({ error: 'This Duo invite code has expired. Ask your partner for a new code.' });
  }

  if (link.ownerUserId === partner.id) {
    return res.status(400).json({ error: 'You cannot accept your own Duo invite code.' });
  }

  const owner = db.findOne('users', u => u.id === link.ownerUserId);
  if (!owner || owner.proPlan !== 'pro_duo' || !isPaidProActive(owner)) {
    return res.status(403).json({ error: 'The Duo plan for this invite is no longer active.' });
  }

  if (getActiveDuoLinkForUser(owner.id)) {
    return res.status(409).json({ error: 'This Duo plan already has an active partner.' });
  }

  const nowIso = new Date().toISOString();
  await db.mutate(data => {
    const targetLink = (data.duoLinks || []).find(l => l.id === link.id);
    if (!targetLink) return;
    targetLink.status = 'active';
    targetLink.partnerUserId = partner.id;
    targetLink.acceptedAt = nowIso;
    targetLink.inviteCodeHash = null; // Single-use: clear hash immediately

    const ownerUser = (data.users || []).find(u => u.id === owner.id);
    if (ownerUser) {
      ownerUser.duoLinkId = link.id;
      ownerUser.duoRole = 'owner';
    }
    const partnerUser = (data.users || []).find(u => u.id === partner.id);
    if (partnerUser) {
      partnerUser.duoLinkId = link.id;
      partnerUser.duoRole = 'partner';
      partnerUser.duoSponsorUserId = owner.id;
    }
  });

  res.json({
    linked: true,
    duoProActive: true,
    message: 'Duo link connected! Both accounts now share in-app wake-ups and check-ins.'
  });
});

// POST /api/duo/unlink - Either user can unlink at any time (immediately ends partner Pro)
router.post('/unlink', authMiddleware, async (req, res) => {
  const link = getActiveDuoLinkForUser(req.user.id);
  if (!link) {
    return res.status(404).json({ error: 'No active Duo link found.' });
  }

  const nowIso = new Date().toISOString();
  await db.mutate(data => {
    const targetLink = (data.duoLinks || []).find(l => l.id === link.id);
    if (targetLink) {
      targetLink.status = 'revoked';
      targetLink.revokedAt = nowIso;
      targetLink.revokedBy = req.user.id;
      targetLink.inviteCodeHash = null;
    }
    for (const u of (data.users || [])) {
      if (u.id === link.ownerUserId || u.id === link.partnerUserId || u.duoLinkId === link.id) {
        delete u.duoLinkId;
        delete u.duoRole;
        delete u.duoSponsorUserId;
      }
    }
  });

  res.json({
    linked: false,
    message: 'Duo link removed. Sharing has stopped and partner access has ended.'
  });
});

// PATCH /api/duo/sharing - Toggle whether the current user shares wake-ups & check-ins with their Duo partner
router.patch('/sharing', authMiddleware, async (req, res) => {
  const link = getActiveDuoLinkForUser(req.user.id);
  if (!link) {
    return res.status(404).json({ error: 'No active Duo link found.' });
  }

  const enabled = Boolean(req.body?.enabled);
  const isOwner = link.ownerUserId === req.user.id;
  await db.update('duoLinks', l => l.id === link.id, isOwner
    ? { ownerShareEnabled: enabled }
    : { partnerShareEnabled: enabled }
  );

  res.json({
    sharingEnabled: enabled,
    message: enabled
      ? 'Sharing turned ON: your partner can see your wake-ups and check-ins in the app.'
      : 'Sharing turned OFF: your wake-ups and check-ins are private to you.'
  });
});

// GET /api/duo/feed - In-app wake-ups and manual check-ins for the user and their active Duo partner
router.get('/feed', authMiddleware, (req, res) => {
  const link = getActiveDuoLinkForUser(req.user.id);
  const ownPings = db.find('lovedOnePings', p => p.userId === req.user.id)
    .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));

  if (!link) {
    return res.json({ linked: false, pings: ownPings, partnerPings: [] });
  }

  const partnerId = link.ownerUserId === req.user.id ? link.partnerUserId : link.ownerUserId;
  const partnerCanShare = canShareInDuo(link, partnerId);
  const partnerPings = partnerCanShare
    ? db.find('lovedOnePings', p => p.userId === partnerId && p.sharedWithDuo !== false)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))
    : [];

  res.json({
    linked: true,
    partnerSharingEnabled: partnerCanShare,
    pings: ownPings,
    partnerPings
  });
});

export { getActiveDuoLinkForUser, canShareInDuo };
export default router;
