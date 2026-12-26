import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';
import { getActiveDuoLinkForUser, canShareInDuo } from './duo.js';

const router = express.Router();

// GET /loved-ones/pings - Get history of wake and peace-of-mind check-ins
router.get('/pings', authMiddleware, (req, res) => {
  try {
    const pings = db.find('lovedOnePings', p => p.userId === req.user.id)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
    res.json({ pings });
  } catch (err) {
    console.error('Fetch pings error:', err);
    res.status(500).json({ error: 'Failed to retrieve check-ins' });
  }
});

// POST /loved-ones/ping - Record manual "I'm safe" check-in (in-app only; no SMS or location tracking)
router.post('/ping', authMiddleware, async (req, res) => {
  try {
    const { status, message } = req.body || {};
    const user = db.findOne('users', u => u.id === req.user.id);
    const activeLink = getActiveDuoLinkForUser(req.user.id);
    const sharedWithDuo = activeLink ? canShareInDuo(activeLink, req.user.id) : false;

    const newPing = {
      id: uuidv4(),
      userId: req.user.id,
      userName: user?.name || user?.username || 'User',
      lovedOneName: user?.lovedOne?.name || 'Partner',
      status: status || 'CHECK_IN_OK',
      message: message || `${user?.name || user?.username || 'Your partner'} checked in from the app.`,
      location: 'In-app check-in',
      sharedWithDuo,
      timestamp: new Date().toISOString()
    };

    await db.insert('lovedOnePings', newPing);
    res.status(201).json({ ping: newPing, message: 'Check-in saved in the app.' });
  } catch (err) {
    console.error('Create ping error:', err);
    res.status(500).json({ error: 'Failed to record check-in' });
  }
});

// GET /loved-ones/status/:userId - Authenticated owner-only companion status
router.get('/status/:userId', authMiddleware, (req, res) => {
  try {
    const { userId } = req.params;
    if (req.user.id !== userId) {
      return res.status(403).json({ error: 'Not authorized to view this status' });
    }
    const user = db.findOne('users', u => u.id === userId);
    if (!user) {
      return res.status(404).json({ error: 'Companion profile not found' });
    }

    const latestPing = db.find('lovedOnePings', p => p.userId === userId)
      .sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp))[0];

    const alarms = db.find('alarms', a => a.userId === userId && a.active);

    res.json({
      userName: user.name || user.username,
      partnerName: user.lovedOne?.name || 'Partner',
      lastAwakeDate: user.lastAwakeDate || null,
      currentStreak: Number.isFinite(Number(user.streak)) ? Number(user.streak) : 0,
      latestPing: latestPing || null,
      upcomingAlarm: alarms[0]?.time || null,
      status: 'ALL_GOOD'
    });
  } catch (err) {
    console.error('Companion status error:', err);
    res.status(500).json({ error: 'Could not load companion status' });
  }
});

export default router;
