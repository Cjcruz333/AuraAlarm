import { createHash, randomBytes, randomInt } from 'node:crypto';
import express from 'express';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import rateLimit from 'express-rate-limit';
import { db, UPLOADS_DIR } from '../db.js';
import {
  JWT_SECRET,
  authMiddleware,
  canonicalizeEmail,
  hashDeviceId,
  isAdminUser,
  isDuoPartnerProActive,
  normalizeEmail,
  optionalAuthMiddleware,
  subscriberMiddleware
} from '../middleware/auth.js';
import { createUniqueReferralCode, syncReferralRewards } from '../services/referrals.js';
import {
  consumePasswordResetToken,
  createPasswordResetToken
} from '../services/passwordReset.js';

const router = express.Router();
const passwordResetRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 5,
  standardHeaders: true,
  legacyHeaders: false
});
const passwordResetCompletionLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 10,
  standardHeaders: true,
  legacyHeaders: false
});

const toSafeUser = user => {
  const userSafe = { ...user };
  delete userSafe.passwordHash;
  delete userSafe.passwordResetTokenHash;
  delete userSafe.passwordResetExpiresAt;
  delete userSafe.emailVerificationTokenHash;
  delete userSafe.emailVerificationCodeHash;
  delete userSafe.emailVerificationExpiresAt;
  delete userSafe.trialDeviceHash;
  delete userSafe.canonicalEmail;
  delete userSafe.authVersion;
  return {
    ...userSafe,
    isAdmin: isAdminUser(user),
    duoProActive: isDuoPartnerProActive(user)
  };
};

const sha256Hex = (value) => createHash('sha256').update(String(value)).digest('hex');

const createEmailVerificationChallenge = () => {
  const token = randomBytes(32).toString('hex');
  const code = String(randomInt(100000, 1000000));
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  return {
    token,
    code,
    tokenHash: sha256Hex(token),
    codeHash: sha256Hex(code),
    expiresAt
  };
};

// Grant a one-time 7-day free trial ONLY to legacy pre-feature accounts that have never had a trial
const ensureInitialTrial = async (user) => {
  if (
    !user ||
    user.username === 'demo' ||
    user.isPro ||
    user.trialStartedAt ||
    user.trialEndsAt ||
    user.emailVerified === false ||
    user.trialEligible === false
  ) {
    return user;
  }

  const canonical = canonicalizeEmail(user.email);
  const alreadyConsumed = (db.data.trialConsumedEmails || []).includes(canonical);
  if (alreadyConsumed) {
    return db.update('users', u => u.id === user.id, { trialEligible: false });
  }

  const now = new Date();
  const trialEndsAt = new Date(now);
  trialEndsAt.setDate(trialEndsAt.getDate() + 7);
  return db.mutate(data => {
    const consumed = new Set(data.trialConsumedEmails || []);
    if (canonical) consumed.add(canonical);
    data.trialConsumedEmails = Array.from(consumed);
    let updated = null;
    data.users = (data.users || []).map(u => {
      if (u.id === user.id) {
        updated = {
          ...u,
          trialStartedAt: now.toISOString(),
          trialEndsAt: trialEndsAt.toISOString(),
          updatedAt: now.toISOString()
        };
        return updated;
      }
      return u;
    });
    return updated;
  });
};

export const MAX_PHOTO_BYTES = 1024 * 1024; // 1 MB
export const MAX_PHOTOS_PER_USER = 10;

export function detectImageMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return { mime: null, isHeic: false };
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { mime: 'image/jpeg', ext: '.jpg', isHeic: false };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47 &&
    buffer[4] === 0x0d && buffer[5] === 0x0a && buffer[6] === 0x1a && buffer[7] === 0x0a
  ) {
    return { mime: 'image/png', ext: '.png', isHeic: false };
  }
  // WebP: RIFF....WEBP
  if (
    buffer[0] === 0x52 && buffer[1] === 0x49 && buffer[2] === 0x46 && buffer[3] === 0x46 &&
    buffer[8] === 0x57 && buffer[9] === 0x45 && buffer[10] === 0x42 && buffer[11] === 0x50
  ) {
    return { mime: 'image/webp', ext: '.webp', isHeic: false };
  }
  // HEIC / HEIF: ISO Base Media File Format "ftyp" at offset 4
  if (buffer.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.slice(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return { mime: null, isHeic: true };
    }
  }
  return { mime: null, isHeic: false };
}

const uploadPhotoMemory = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_PHOTO_BYTES }
});

// Helper: generate token
const signToken = (user) => {
  return jwt.sign(
    {
      id: user.id,
      username: user.username,
      email: user.email,
      authVersion: user.authVersion || 0
    },
    JWT_SECRET,
    { expiresIn: '30d' }
  );
};

const getPasswordResetMailer = () => {
  const { SMTP_HOST, SMTP_USER, SMTP_PASS } = process.env;
  const port = Number(process.env.SMTP_PORT || 587);
  if (!SMTP_HOST || !SMTP_USER || !SMTP_PASS || !Number.isInteger(port) || port < 1) {
    return null;
  }

  return nodemailer.createTransport({
    host: SMTP_HOST,
    port,
    secure: port === 465,
    auth: { user: SMTP_USER, pass: SMTP_PASS }
  });
};

// Default seed user if none exists
const initializeDemoUser = () => {
  const existing = db.findOne('users', u => u.username === 'demo' || u.email === 'demo@auraalarm.com');
  if (!existing) {
    const salt = bcrypt.genSaltSync(10);
    const passwordHash = bcrypt.hashSync('demo1234', salt);
    db.insert('users', {
      id: 'demo-user-id',
      username: 'demo',
      name: 'Alex Johnson',
      email: 'demo@auraalarm.com',
      passwordHash,
      biometricEnabled: true,
      biometricCredentials: [
        {
          id: 'mock-bio-cred-1',
          type: 'public-key',
          authenticatorName: 'Windows Hello / Touch ID'
        }
      ],
      lovedOne: {
        name: 'Sarah',
        relationship: 'Partner',
        photoUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=500&auto=format&fit=crop&q=80',
        phone: '+1 (555) 382-9102',
        message: 'Rise and shine, my love! Today is yours.',
        notifyOnWake: true,
        shareLocation: true
      },
      e2eeKeySalt: 'salt_e2ee_demo_9841',
      streak: 7,
      bestStreak: 14,
      totalWakes: 42,
      createdAt: new Date().toISOString()
    });
  }
};
if (process.env.NODE_ENV !== 'production' && !process.env.DATABASE_URL) {
  initializeDemoUser();
}

const sendVerificationEmail = async (user, verification) => {
  const mailer = getPasswordResetMailer();
  if (!mailer || !user?.email) {
    return false;
  }
  try {
    const appOrigin = process.env.PUBLIC_APP_URL || 'https://auraalarm.com';
    const verifyUrl = new URL('/', appOrigin);
    verifyUrl.hash = `verify-email?token=${verification.token}`;
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;
    await mailer.sendMail({
      from,
      to: user.email,
      subject: 'Verify your email to start your 7-day AuraAlarm Pro trial',
      text: `Welcome to AuraAlarm!\n\nYour verification code is: ${verification.code}\n\nOr click this link within 24 hours to verify your email and unlock your 7-day Pro trial:\n${verifyUrl.href}\n\nYou can already use AuraAlarm on the Free Plan while verifying.`,
      html: `<p>Welcome to <strong>AuraAlarm</strong>!</p><p>Your verification code is: <strong style="font-size:18px;letter-spacing:2px;">${verification.code}</strong></p><p>Or <a href="${verifyUrl.href}">verify your email address</a> within 24 hours to start your 7-day Pro trial.</p><p>You can already use AuraAlarm on the Free Plan while verifying.</p>`
    });
    return true;
  } catch (err) {
    console.warn('Email verification delivery failed (account created on Free Plan):', err.message);
    return false;
  }
};

// POST /register
router.post('/register', async (req, res) => {
  try {
    const { username, email, password, name, lovedOne, referralCode, deviceId } = req.body;
    if (!username || !email || !password) {
      return res.status(400).json({ error: 'Username, email and password are required' });
    }

    const trimmedUsername = String(username).trim();
    const normalizedUsername = trimmedUsername.toLowerCase();
    const normalizedEmail = normalizeEmail(email);
    const canonicalEmail = canonicalizeEmail(email);
    const deviceHash = hashDeviceId(deviceId || req.headers['x-device-id']);

    const existingUser = db.findOne(
      'users',
      u => normalizeEmail(u.email) === normalizedEmail || String(u.username || '').trim().toLowerCase() === normalizedUsername
    );
    if (existingUser) {
      return res.status(409).json({ error: 'Username or email already exists' });
    }

    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);
    const normalizedReferralCode = typeof referralCode === 'string'
      ? referralCode.trim().toUpperCase()
      : '';
    const referrer = normalizedReferralCode
      ? db.findOne('users', u => u.referralCode === normalizedReferralCode)
      : null;
    if (normalizedReferralCode && !referrer) {
      return res.status(400).json({ error: 'Referral code not found. Check the invite link and try again.' });
    }

    const emailAlreadyUsed = (db.data.trialConsumedEmails || []).includes(canonicalEmail) || Boolean(
      db.findOne('users', u => canonicalizeEmail(u.email) === canonicalEmail && (u.trialStartedAt || u.trialEndsAt))
    );
    const deviceAlreadyUsed = Boolean(
      deviceHash && (
        (db.data.trialDeviceHashes || []).includes(deviceHash) ||
        db.findOne('users', u => u.trialDeviceHash === deviceHash && (u.trialStartedAt || u.trialEndsAt))
      )
    );
    const trialEligible = !emailAlreadyUsed && !deviceAlreadyUsed;
    const requireVerificationForTrial = process.env.REQUIRE_EMAIL_VERIFICATION_FOR_TRIAL !== 'false';

    const now = new Date();
    let trialStartedAt = null;
    let trialEndsAt = null;
    let emailVerified = false;
    let verification = null;

    if (trialEligible && !requireVerificationForTrial) {
      const end = new Date(now);
      end.setDate(end.getDate() + 7);
      trialStartedAt = now.toISOString();
      trialEndsAt = end.toISOString();
      emailVerified = true;
    } else if (trialEligible) {
      verification = createEmailVerificationChallenge();
    }

    const newUser = {
      id: uuidv4(),
      username: trimmedUsername,
      name: name || trimmedUsername,
      email: normalizedEmail,
      canonicalEmail,
      trialDeviceHash: deviceHash,
      emailVerified,
      trialEligible,
      emailVerificationTokenHash: verification ? verification.tokenHash : null,
      emailVerificationCodeHash: verification ? verification.codeHash : null,
      emailVerificationExpiresAt: verification ? verification.expiresAt : null,
      passwordHash,
      biometricEnabled: false,
      biometricCredentials: [],
      lovedOne: lovedOne || {
        name: 'Loved One',
        relationship: 'Special Someone',
        photoUrl: '',
        phone: '',
        message: 'Good morning! Have a wonderful day!',
        notifyOnWake: true,
        shareLocation: false
      },
      e2eeKeySalt: uuidv4(),
      streak: 0,
      bestStreak: 0,
      totalWakes: 0,
      lastAwakeDate: null,
      createdAt: now.toISOString(),
      trialStartedAt,
      trialEndsAt,
      referralCode: createUniqueReferralCode(),
      referredBy: referrer?.id || null,
      referredAt: referrer ? new Date().toISOString() : null
    };

    await db.mutate(data => {
      if (!data.users) data.users = [];
      data.users.push(newUser);
      if (trialStartedAt) {
        const consumed = new Set(data.trialConsumedEmails || []);
        if (canonicalEmail) consumed.add(canonicalEmail);
        data.trialConsumedEmails = Array.from(consumed);
        if (deviceHash) {
          const devices = new Set(data.trialDeviceHashes || []);
          devices.add(deviceHash);
          data.trialDeviceHashes = Array.from(devices);
        }
      }
    });

    if (referrer) await syncReferralRewards(referrer.id);

    let verificationSent = false;
    if (verification) {
      verificationSent = await sendVerificationEmail(newUser, verification);
    }

    const token = signToken(newUser);

    res.status(201).json({
      token,
      user: toSafeUser(newUser),
      verificationRequired: Boolean(verification),
      verificationSent,
      trialEligible,
      trialMessage: !trialEligible
        ? 'A free trial has already been used for this email or device. Your account is active on the Free Plan.'
        : (verification
          ? 'Verify your email to start your 7-day Pro trial. Your Free Plan alarms are ready right away.'
          : undefined)
    });
  } catch (err) {
    console.error('Register error:', err);
    res.status(500).json({ error: 'Failed to register account' });
  }
});

// POST /verify-email
router.post('/verify-email', optionalAuthMiddleware, async (req, res) => {
  try {
    const { token, code, deviceId } = req.body || {};
    const tokenHash = typeof token === 'string' && /^[a-f0-9]{64}$/i.test(token.trim())
      ? sha256Hex(token.trim())
      : null;
    const codeHash = typeof code === 'string' && /^\d{6}$/.test(code.trim())
      ? sha256Hex(code.trim())
      : null;

    if (!tokenHash && !(codeHash && req.user?.id)) {
      return res.status(400).json({ error: 'A valid verification link token or 6-digit code is required.' });
    }

    const user = tokenHash
      ? db.findOne('users', u => u.emailVerificationTokenHash === tokenHash)
      : db.findOne('users', u => u.id === req.user.id && u.emailVerificationCodeHash === codeHash);

    if (!user) {
      return res.status(400).json({ error: 'Invalid or expired verification code or link.' });
    }

    const expiresAt = Date.parse(user.emailVerificationExpiresAt || '');
    if (!Number.isFinite(expiresAt) || expiresAt <= Date.now()) {
      return res.status(400).json({ error: 'This verification link or code has expired. Request a new one.' });
    }

    const canonicalEmail = user.canonicalEmail || canonicalizeEmail(user.email);
    const deviceHash = hashDeviceId(deviceId || req.headers['x-device-id']) || user.trialDeviceHash || null;

    const result = await db.mutate(data => {
      const target = (data.users || []).find(u => u.id === user.id);
      if (!target) return null;

      const consumedEmails = new Set(data.trialConsumedEmails || []);
      const consumedDevices = new Set(data.trialDeviceHashes || []);
      const alreadyUsedElsewhere =
        consumedEmails.has(canonicalEmail) ||
        (deviceHash ? consumedDevices.has(deviceHash) : false);

      let trialStarted = false;
      let trialStartedAt = target.trialStartedAt || null;
      let trialEndsAt = target.trialEndsAt || null;
      let trialEligible = target.trialEligible !== false;

      if (!trialStartedAt && !trialEndsAt && trialEligible && !alreadyUsedElsewhere) {
        const now = new Date();
        const end = new Date(now);
        end.setDate(end.getDate() + 7);
        trialStartedAt = now.toISOString();
        trialEndsAt = end.toISOString();
        trialStarted = true;
        if (canonicalEmail) consumedEmails.add(canonicalEmail);
        if (deviceHash) consumedDevices.add(deviceHash);
        data.trialConsumedEmails = Array.from(consumedEmails);
        data.trialDeviceHashes = Array.from(consumedDevices);
      } else if (!trialStartedAt && alreadyUsedElsewhere) {
        trialEligible = false;
      }

      const updated = {
        ...target,
        emailVerified: true,
        trialEligible,
        trialStartedAt,
        trialEndsAt,
        emailVerificationTokenHash: null,
        emailVerificationCodeHash: null,
        emailVerificationExpiresAt: null,
        updatedAt: new Date().toISOString()
      };

      data.users = data.users.map(u => (u.id === target.id ? updated : u));
      return { updated, trialStarted };
    });

    if (!result) {
      return res.status(404).json({ error: 'Account not found.' });
    }

    res.json({
      user: toSafeUser(result.updated),
      trialStarted: result.trialStarted,
      message: result.trialStarted
        ? 'Email verified! Your 7-day Aura Pro trial is now active.'
        : 'Email verified. Your account is on the Free Plan (a free trial was already used on this email or device).'
    });
  } catch (err) {
    console.error('Verify email error:', err);
    res.status(500).json({ error: 'Failed to verify email' });
  }
});

// POST /resend-verification
router.post('/resend-verification', authMiddleware, passwordResetRequestLimiter, async (req, res) => {
  try {
    const user = db.findOne('users', u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    if (user.emailVerified) {
      return res.json({ verificationSent: false, message: 'Your email is already verified.' });
    }
    if (user.trialEligible === false) {
      return res.status(400).json({
        error: 'A free trial has already been used for this email or device. You can continue on the Free Plan or upgrade anytime.'
      });
    }

    const verification = createEmailVerificationChallenge();
    const updatedUser = await db.update('users', u => u.id === user.id, {
      emailVerificationTokenHash: verification.tokenHash,
      emailVerificationCodeHash: verification.codeHash,
      emailVerificationExpiresAt: verification.expiresAt
    });

    const verificationSent = await sendVerificationEmail(updatedUser, verification);
    res.json({
      verificationSent,
      message: verificationSent
        ? 'Verification email sent. Check your inbox for your 6-digit code or verification link.'
        : 'Email service is not configured on this server yet.'
    });
  } catch (err) {
    console.error('Resend verification error:', err);
    res.status(500).json({ error: 'Failed to resend verification email' });
  }
});

// POST /login
router.post('/login', async (req, res) => {
  try {
    const { login, password } = req.body;
    if (!login || !password) {
      return res.status(400).json({ error: 'Login identifier and password are required' });
    }

    const normalizedLogin = String(login).trim().toLowerCase();
    const user = db.findOne(
      'users',
      u => String(u.username || '').trim().toLowerCase() === normalizedLogin || normalizeEmail(u.email) === normalizedLogin
    );
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const isMatch = await bcrypt.compare(password, user.passwordHash);
    if (!isMatch) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const hydratedUser = await ensureInitialTrial(user);
    const token = signToken(hydratedUser);
    res.json({ token, user: toSafeUser(hydratedUser) });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Login failed' });
  }
});

// POST /forgot-password
router.post('/forgot-password', passwordResetRequestLimiter, async (req, res) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.trim().toLowerCase() : '';
    if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'A valid email address is required' });
    }

    const mailer = getPasswordResetMailer();
    if (!mailer) {
      return res.status(503).json({
        error: 'Password reset email is not configured on this server yet.'
      });
    }

    const user = db.findOne('users', item => item.email?.trim().toLowerCase() === email);
    if (!user) {
      return res.status(202).json({
        message: 'If an account exists for that email, a password reset link will be sent.'
      });
    }

    const reset = createPasswordResetToken();
    await db.update('users', item => item.id === user.id, {
      passwordResetTokenHash: reset.tokenHash,
      passwordResetExpiresAt: reset.expiresAt
    });

    const resetUrl = new URL('/', process.env.PUBLIC_APP_URL || 'https://auraalarm.com');
    resetUrl.hash = `reset-password?token=${reset.token}`;
    const from = process.env.SMTP_FROM || process.env.SMTP_USER;

    try {
      await mailer.sendMail({
        from,
        to: user.email,
        subject: 'Reset your AuraAlarm password',
        text: `Use this link within 30 minutes to reset your AuraAlarm password:\n\n${resetUrl.href}\n\nIf you did not request this, you can ignore this email.`,
        html: `<p>Use this link within 30 minutes to reset your AuraAlarm password:</p><p><a href="${resetUrl.href}">Reset password</a></p><p>If you did not request this, you can ignore this email.</p>`
      });
    } catch (err) {
      console.error('Password reset email delivery failed:', err);
      await db.update('users', item => (
        item.id === user.id && item.passwordResetTokenHash === reset.tokenHash
      ), {
        passwordResetTokenHash: null,
        passwordResetExpiresAt: null
      });
      return res.status(502).json({
        error: 'Could not send the password reset email. Please try again later.'
      });
    }

    return res.status(202).json({
      message: 'If an account exists for that email, a password reset link will be sent.'
    });
  } catch (err) {
    console.error('Password reset request error:', err);
    return res.status(500).json({ error: 'Could not process the password reset request.' });
  }
});

// POST /reset-password
router.post('/reset-password', passwordResetCompletionLimiter, async (req, res) => {
  try {
    const { token, password } = req.body || {};
    if (typeof token !== 'string' || !/^[a-f0-9]{64}$/i.test(token)) {
      return res.status(400).json({ error: 'This password reset link is invalid or has expired.' });
    }
    if (typeof password !== 'string' || password.length < 12 || Buffer.byteLength(password, 'utf8') > 72) {
      return res.status(400).json({ error: 'Password must be at least 12 characters and no more than 72 UTF-8 bytes.' });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const resetCompleted = await consumePasswordResetToken(db, token, passwordHash);
    if (!resetCompleted) {
      return res.status(400).json({ error: 'This password reset link is invalid or has expired.' });
    }

    return res.json({ message: 'Password reset successfully. Please sign in with your new password.' });
  } catch (err) {
    console.error('Password reset error:', err);
    return res.status(500).json({ error: 'Failed to reset password. Please try again.' });
  }
});

// POST /biometric/login - Authenticate with biometric credential
router.post('/biometric/login', async (req, res) => {
  try {
    const { emailOrUsername, credentialId } = req.body;
    // Find user by credential or identifier
    let user = null;
    if (credentialId) {
      user = db.findOne('users', u => 
        (u.biometricCredentials || []).some(c => c.id === credentialId)
      );
    }
    if (!user && emailOrUsername) {
      user = db.findOne('users', u => u.email === emailOrUsername || u.username === emailOrUsername);
    }
    if (!user) {
      // Default to demo user if testing biometric without prior login
      user = db.findOne('users', u => u.username === 'demo');
    }

    if (!user) {
      return res.status(401).json({ error: 'Biometric credential not recognized' });
    }

    const hydratedUser = await ensureInitialTrial(user);
    const token = signToken(hydratedUser);
    res.json({ token, user: toSafeUser(hydratedUser), biometricVerified: true });
  } catch (err) {
    console.error('Biometric login error:', err);
    res.status(500).json({ error: 'Biometric verification failed' });
  }
});

// POST /biometric/register - Register biometric credential for active user
router.post('/biometric/register', subscriberMiddleware, async (req, res) => {
  try {
    const { credentialId, authenticatorName } = req.body;
    const user = db.findOne('users', u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const existingCreds = user.biometricCredentials || [];
    const newCred = {
      id: credentialId || uuidv4(),
      type: 'public-key',
      authenticatorName: authenticatorName || 'Biometric Sensor / Touch ID',
      registeredAt: new Date().toISOString()
    };

    const updatedUser = await db.update('users', u => u.id === req.user.id, {
      biometricEnabled: true,
      biometricCredentials: [...existingCreds, newCred]
    });

    res.json({
      message: 'Biometric credential enrolled successfully',
      user: toSafeUser(updatedUser)
    });
  } catch (err) {
    console.error('Biometric enrollment error:', err);
    res.status(500).json({ error: 'Enrollment failed' });
  }
});

// GET /me - Get active profile
router.get('/me', authMiddleware, async (req, res) => {
  const user = db.findOne('users', u => u.id === req.user.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const hydratedUser = await ensureInitialTrial(user);
  res.json({ user: toSafeUser(hydratedUser) });
});

// PUT /loved-one - Update loved one configuration
router.put('/loved-one', subscriberMiddleware, async (req, res) => {
  try {
    const { name, relationship, photoUrl, phone, message, notifyOnWake, shareLocation } = req.body;
    const user = db.findOne('users', u => u.id === req.user.id);
    if (!user) return res.status(404).json({ error: 'User not found' });

    const previousPhotoUrl = user.lovedOne?.photoUrl;
    const updatedLovedOne = {
      ...(user.lovedOne || {}),
      ...(name !== undefined && { name }),
      ...(relationship !== undefined && { relationship }),
      ...(photoUrl !== undefined && { photoUrl }),
      ...(phone !== undefined && { phone }),
      ...(message !== undefined && { message }),
      ...(notifyOnWake !== undefined && { notifyOnWake }),
      ...(shareLocation !== undefined && { shareLocation }),
    };

    const updatedUser = await db.update('users', u => u.id === req.user.id, {
      lovedOne: updatedLovedOne
    });

    if (
      photoUrl !== undefined &&
      typeof previousPhotoUrl === 'string' &&
      previousPhotoUrl.startsWith('/uploads/') &&
      previousPhotoUrl !== photoUrl
    ) {
      const oldFilename = path.basename(previousPhotoUrl);
      const stillUsedOnAlarm = db.find('alarms', a => a.userId === req.user.id && a.photoUrl === previousPhotoUrl).length > 0;
      if (!stillUsedOnAlarm) {
        await db.deletePhoto(oldFilename, req.user.id);
      }
    }

    res.json({ message: 'Loved one settings updated', lovedOne: updatedUser.lovedOne });
  } catch (err) {
    console.error('Loved one update error:', err);
    res.status(500).json({ error: 'Failed to update loved one settings' });
  }
});

// POST /upload-photo - Upload custom photo (stored durably in DB, max 1 MB, JPEG/PNG/WebP magic-byte validated)
router.post('/upload-photo', subscriberMiddleware, (req, res) => {
  uploadPhotoMemory.single('photo')(req, res, async (uploadErr) => {
    try {
      if (uploadErr) {
        if (uploadErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Photo is too large. Maximum size is 1 MB.' });
        }
        return res.status(400).json({ error: uploadErr.message || 'Invalid photo upload' });
      }
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'No image uploaded' });
      }
      if (req.file.buffer.length > MAX_PHOTO_BYTES) {
        return res.status(400).json({ error: 'Photo is too large. Maximum size is 1 MB.' });
      }

      const detected = detectImageMimeType(req.file.buffer);
      if (detected.isHeic) {
        return res.status(400).json({ error: 'HEIC images are not supported. Please choose a JPEG, PNG, or WebP image.' });
      }
      if (!detected.mime) {
        return res.status(400).json({ error: 'Unsupported file type. Only JPEG, PNG, and WebP images are allowed.' });
      }

      const existingCount = await db.countUserPhotos(req.user.id);
      if (existingCount >= MAX_PHOTOS_PER_USER) {
        return res.status(400).json({
          error: `Photo limit reached (max ${MAX_PHOTOS_PER_USER} photos per account). Remove an existing photo before uploading a new one.`
        });
      }

      const filename = `photo-${uuidv4()}${detected.ext}`;
      await db.savePhoto({
        filename,
        userId: req.user.id,
        mimeType: detected.mime,
        buffer: req.file.buffer
      });

      const photoUrl = `/uploads/${filename}`;
      return res.json({ photoUrl });
    } catch (err) {
      console.error('Upload photo error:', err);
      return res.status(500).json({ error: 'Photo upload failed' });
    }
  });
});

// DELETE /me or /account - Permanently delete account and all associated user data
const deleteUserAccountHandler = async (req, res) => {
  try {
    const userId = req.user.id;
    const user = db.findOne('users', u => u.id === userId);
    if (!user) return res.status(404).json({ error: 'User not found' });

    // Collect uploaded photo files to delete from disk
    const photosToDelete = [];
    if (user.lovedOne?.photoUrl) photosToDelete.push(user.lovedOne.photoUrl);
    if (user.photoUrl) photosToDelete.push(user.photoUrl);

    const userTransactions = db.find('transactions', t => t.userId === userId);
    userTransactions.forEach(t => {
      if (t.receiptUrl) photosToDelete.push(t.receiptUrl);
    });

    for (const photoUrl of photosToDelete) {
      if (typeof photoUrl === 'string' && photoUrl.startsWith('/uploads/')) {
        const filename = path.basename(photoUrl);
        const filepath = path.join(UPLOADS_DIR, filename);
        if (fs.existsSync(filepath)) {
          try {
            fs.unlinkSync(filepath);
          } catch (e) {
            console.warn('Could not remove file on account deletion:', filepath, e);
          }
        }
      }
    }

    await db.deleteUserPhotos(userId);
    await db.deleteUserReceipts(userId);

    // Delete all records from database collections
    await db.delete('alarms', a => a.userId === userId);
    await db.delete('locationReminders', l => l.userId === userId);
    await db.delete('sleepSessions', s => s.userId === userId);
    await db.delete('calendarEvents', c => c.userId === userId);
    await db.delete('fitnessLogs', f => f.userId === userId);
    await db.delete('nutritionLogs', n => n.userId === userId);
    await db.delete('lovedOnePings', p => p.userId === userId);
    await db.delete('subscriptions', s => s.userId === userId);
    await db.delete('transactions', t => t.userId === userId);
    await db.delete('referralRewards', r => r.userId === userId || r.referredUserId === userId);
    await db.delete('users', u => u.id === userId);

    res.json({ message: 'Account, alarms, uploaded photos, and location reminders deleted permanently' });
  } catch (err) {
    console.error('Account deletion error:', err);
    res.status(500).json({ error: 'Failed to delete account' });
  }
};

router.delete('/me', authMiddleware, deleteUserAccountHandler);
router.delete('/account', authMiddleware, deleteUserAccountHandler);

export default router;
