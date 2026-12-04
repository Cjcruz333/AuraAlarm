import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { createHash } from 'node:crypto';
import { db } from '../db.js';
import { canonicalizeEmail, hashDeviceId, subscriberMiddleware } from '../middleware/auth.js';
import authRoutes from './auth.js';
import alarmRoutes from './alarms.js';
import sleepRoutes from './sleep.js';
import locationRoutes from './location.js';
import statsRoutes from './stats.js';

const createTestApp = () => {
  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/alarms', alarmRoutes);
  app.use('/api/sleep', sleepRoutes);
  app.use('/api/location', subscriberMiddleware, locationRoutes);
  app.use('/api/stats', subscriberMiddleware, statsRoutes);
  return app;
};

const withServer = async (fn) => {
  const originalData = JSON.parse(JSON.stringify(db.data));
  const originalSave = db.save.bind(db);
  // Prevent tests from mutating server/data/database.json on disk
  db.save = () => {};
  db.data = {
    users: [],
    alarms: [],
    sleepSessions: [],
    locationReminders: [],
    calendarEvents: [],
    fitnessLogs: [],
    nutritionLogs: [],
    lovedOnePings: [],
    feedbackMessages: [],
    subscriptions: [],
    transactions: [],
    payments: [],
    referralRewards: [],
    trialConsumedEmails: [],
    trialDeviceHashes: []
  };

  const app = createTestApp();
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api`;

  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.data = originalData;
    db.save = originalSave;
  }
};

const apiCall = async (baseUrl, path, { method = 'GET', token, body } = {}) => {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const json = await res.json().catch(() => ({}));
  return { status: res.status, json };
};

test('canonicalizeEmail normalizes Gmail dots, +tags, and googlemail.com', () => {
  assert.equal(canonicalizeEmail('J.Doe+test@googlemail.com'), 'jdoe@gmail.com');
  assert.equal(canonicalizeEmail('User.Name+promo@outlook.com'), 'user.name@outlook.com');
});

test('brand-new registration -> email verification -> 7-day trial -> expiry -> Free Plan enforcement', async () => {
  await withServer(async (baseUrl) => {
    const deviceId = 'device-uuid-1111-2222-3333-444455556666';

    // 1. Register brand-new user (no SMTP locally -> must NOT block sign-up)
    const reg = await apiCall(baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        username: 'brandnewuser',
        email: 'Brand.New+1@gmail.com',
        password: 'StrongPassword123!',
        deviceId
      }
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.json.user.emailVerified, false);
    assert.equal(reg.json.user.trialStartedAt, null);
    assert.equal(reg.json.trialEligible, true);
    const token = reg.json.token;

    // 2. While unverified (Free Plan), basic alarm works, VIP sleep sound is blocked
    const freeAlarm = await apiCall(baseUrl, '/alarms', {
      method: 'POST',
      token,
      body: { time: '06:45', label: 'Free Morning' }
    });
    assert.equal(freeAlarm.status, 201);

    const vipSleepBeforeVerify = await apiCall(baseUrl, '/sleep/session', {
      method: 'POST',
      token,
      body: { soundId: 'astral_solfeggio' }
    });
    assert.equal(vipSleepBeforeVerify.status, 403);
    assert.equal(vipSleepBeforeVerify.json.code, 'SUBSCRIPTION_REQUIRED');

    // 3. Simulate user clicking verification link/entering 6-digit code
    const storedUser = db.findOne('users', u => u.username === 'brandnewuser');
    const verifyToken = 'a'.repeat(64);
    storedUser.emailVerificationTokenHash = createHash('sha256').update(verifyToken).digest('hex');
    storedUser.emailVerificationExpiresAt = new Date(Date.now() + 60_000).toISOString();

    const verifyRes = await apiCall(baseUrl, '/auth/verify-email', {
      method: 'POST',
      body: { token: verifyToken, deviceId }
    });
    assert.equal(verifyRes.status, 200);
    assert.equal(verifyRes.json.trialStarted, true);
    assert.ok(verifyRes.json.user.trialEndsAt);
    assert.ok(db.data.trialConsumedEmails.includes('brandnew@gmail.com'));
    assert.ok(db.data.trialDeviceHashes.includes(hashDeviceId(deviceId)));

    // 4. During active trial: create 4 more active alarms (total 5) + VIP sleep + loved-one alarm
    for (let i = 2; i <= 5; i++) {
      const a = await apiCall(baseUrl, '/alarms', {
        method: 'POST',
        token,
        body: {
          time: `07:0${i}`,
          label: `Trial Alarm ${i}`,
          soundId: 'zen_bell',
          lovedOneName: 'Sarah',
          customMessage: 'Good morning!'
        }
      });
      assert.equal(a.status, 201);
    }
    const vipSleepDuringTrial = await apiCall(baseUrl, '/sleep/session', {
      method: 'POST',
      token,
      body: { soundId: 'astral_solfeggio' }
    });
    assert.equal(vipSleepDuringTrial.status, 201);

    // 5. Expire the trial
    const currentUser = db.findOne('users', u => u.username === 'brandnewuser');
    currentUser.trialEndsAt = new Date(Date.now() - 60_000).toISOString();

    // GET /alarms must preserve ALL 5 alarms (no deletion) and auto-switch excess active (>3) to active: false
    const getAfterExpiry = await apiCall(baseUrl, '/alarms', { token });
    assert.equal(getAfterExpiry.status, 200);
    assert.equal(getAfterExpiry.json.alarms.length, 5);
    assert.equal(getAfterExpiry.json.alarms.filter(a => a.active).length, 3);
    assert.equal(getAfterExpiry.json.downgradedActiveCount, 2);

    // 6. Expired user cannot activate a 4th alarm
    const fourthInactive = getAfterExpiry.json.alarms.find(a => !a.active);
    const toggleRes = await apiCall(baseUrl, `/alarms/${fourthInactive.id}/toggle`, {
      method: 'PATCH',
      token
    });
    assert.equal(toggleRes.status, 403);
    assert.equal(toggleRes.json.code, 'FREE_PLAN_ALARM_LIMIT');

    // Expired user cannot create a premium alarm or log VIP sleep sound
    const premiumPost = await apiCall(baseUrl, '/alarms', {
      method: 'POST',
      token,
      body: { time: '09:00', active: false, lovedOneName: 'Bypass' }
    });
    assert.equal(premiumPost.status, 403);
    assert.equal(premiumPost.json.code, 'SUBSCRIPTION_REQUIRED');

    const vipSleepAfterExpiry = await apiCall(baseUrl, '/sleep/session', {
      method: 'POST',
      token,
      body: { soundId: 'astral_solfeggio' }
    });
    assert.equal(vipSleepAfterExpiry.status, 403);

    // Standard sleep sound and alarm dismiss still work on Free Plan
    const stdSleep = await apiCall(baseUrl, '/sleep/session', {
      method: 'POST',
      token,
      body: { soundId: 'rain_window' }
    });
    assert.equal(stdSleep.status, 201);

    const dismissRes = await apiCall(baseUrl, `/alarms/${getAfterExpiry.json.alarms[0].id}/dismiss`, {
      method: 'POST',
      token
    });
    assert.equal(dismissRes.status, 200);
    assert.equal(dismissRes.json.freePlan, true);

    // Location & stats routes remain blocked (403)
    const locRes = await apiCall(baseUrl, '/location', { token });
    assert.equal(locRes.status, 403);
    const statsRes = await apiCall(baseUrl, '/stats/dashboard', { token });
    assert.equal(statsRes.status, 403);

    // 7. Re-logging in as expired user does NOT grant a new trial
    const relogin = await apiCall(baseUrl, '/auth/login', {
      method: 'POST',
      body: { login: 'brandnewuser', password: 'StrongPassword123!' }
    });
    assert.equal(relogin.status, 200);
    assert.equal(Date.parse(relogin.json.user.trialEndsAt) <= Date.now(), true);

    // 8. Second account with canonical-same Gmail OR same deviceId gets NO trial
    const dupDeviceReg = await apiCall(baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        username: 'secondacct',
        email: 'another@example.com',
        password: 'StrongPassword123!',
        deviceId
      }
    });
    assert.equal(dupDeviceReg.status, 201);
    assert.equal(dupDeviceReg.json.trialEligible, false);
    assert.equal(dupDeviceReg.json.user.trialStartedAt, null);

    const dupEmailReg = await apiCall(baseUrl, '/auth/register', {
      method: 'POST',
      body: {
        username: 'thirdacct',
        email: 'brandnew+second@googlemail.com',
        password: 'StrongPassword123!',
        deviceId: 'completely-different-device-id-9999'
      }
    });
    assert.equal(dupEmailReg.status, 201);
    assert.equal(dupEmailReg.json.trialEligible, false);
    assert.equal(dupEmailReg.json.user.trialStartedAt, null);
  });
});

test('paid monthly, paid lifetime, pending, and rejected users retain their exact status', async () => {
  await withServer(async (baseUrl) => {
    const futureIso = new Date(Date.now() + 15 * 86400_000).toISOString();
    const pastIso = new Date(Date.now() - 5 * 86400_000).toISOString();

    db.data.users.push(
      {
        id: 'paid-monthly',
        username: 'monthlyuser',
        email: 'monthly@example.com',
        passwordHash: 'x',
        isPro: true,
        proPlan: 'pro_monthly',
        subscriptionStatus: 'active',
        proExpiresAt: futureIso
      },
      {
        id: 'paid-lifetime',
        username: 'lifetimeuser',
        email: 'lifetime@example.com',
        passwordHash: 'x',
        isPro: true,
        proPlan: 'pro_lifetime',
        subscriptionStatus: 'active',
        proExpiresAt: null
      },
      {
        id: 'pending-user',
        username: 'pendinguser',
        email: 'pending@example.com',
        passwordHash: 'x',
        isPro: false,
        subscriptionStatus: 'pending_verification',
        trialEndsAt: pastIso
      },
      {
        id: 'rejected-user',
        username: 'rejecteduser',
        email: 'rejected@example.com',
        passwordHash: 'x',
        isPro: false,
        subscriptionStatus: 'rejected',
        trialEndsAt: pastIso
      }
    );

    const jwt = (await import('jsonwebtoken')).default;
    const { JWT_SECRET } = await import('../middleware/auth.js');
    const sign = (u) => jwt.sign({ id: u.id, username: u.username, email: u.email, authVersion: 0 }, JWT_SECRET);

    // Paid monthly & lifetime can log VIP sleep & access stats
    for (const u of db.data.users.slice(0, 2)) {
      const statsRes = await apiCall(baseUrl, '/stats/dashboard', { token: sign(u) });
      assert.equal(statsRes.status, 200);
    }

    // Pending & rejected keep their subscriptionStatus & can still create Free Plan alarms
    for (const u of db.data.users.slice(2)) {
      const token = sign(u);
      const meRes = await apiCall(baseUrl, '/auth/me', { token });
      assert.equal(meRes.status, 200);
      assert.equal(meRes.json.user.subscriptionStatus, u.subscriptionStatus);

      const alarmRes = await apiCall(baseUrl, '/alarms', {
        method: 'POST',
        token,
        body: { time: '07:30', label: 'Still Works' }
      });
      assert.equal(alarmRes.status, 201);
    }
  });
});
