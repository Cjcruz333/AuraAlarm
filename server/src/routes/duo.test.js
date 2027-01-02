import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { JWT_SECRET, subscriberMiddleware } from '../middleware/auth.js';
import authRoutes from './auth.js';
import alarmRoutes from './alarms.js';
import lovedOneRoutes from './lovedones.js';
import duoRoutes from './duo.js';
import subscriptionRoutes from './subscriptions.js';
import { hasPremiumAccess, isFreeTrialActive, isFreeTrialExpired } from '../../../client/src/utils/planAccess.js';

test('Aura Duo Stage 1: two test accounts invite, accept, share feed, toggle sharing, unlink, and keep Duo purchases blocked', async () => {
  const originalData = JSON.parse(JSON.stringify(db.data));
  const originalSave = db.save.bind(db);
  db.save = () => {};
  db.data = {
    users: [
      {
        id: 'duo-owner',
        username: 'owner',
        name: 'Owner User',
        email: 'owner@example.com',
        role: 'user',
        isPro: true,
        proPlan: 'pro_duo',
        subscriptionStatus: 'active',
        proExpiresAt: new Date(Date.now() + 30 * 86400000).toISOString(),
        streak: 0,
        bestStreak: 0,
        totalWakes: 0,
        lovedOne: { name: 'Partner User', notifyOnWake: true, shareLocation: false }
      },
      {
        id: 'duo-partner',
        username: 'partner',
        name: 'Partner User',
        email: 'partner@example.com',
        role: 'user',
        isPro: false,
        subscriptionStatus: 'free',
        trialEndsAt: new Date(Date.now() - 86400000).toISOString(),
        streak: 0,
        bestStreak: 0,
        totalWakes: 0,
        lovedOne: { name: 'Owner User', notifyOnWake: true, shareLocation: false }
      },
      {
        id: 'outsider',
        username: 'outsider',
        name: 'Outsider',
        email: 'outsider@example.com',
        role: 'user',
        isPro: false,
        subscriptionStatus: 'free',
        trialEndsAt: new Date(Date.now() - 86400000).toISOString()
      }
    ],
    alarms: [],
    sleepSessions: [],
    locationReminders: [],
    calendarEvents: [],
    fitnessLogs: [],
    nutritionLogs: [],
    lovedOnePings: [],
    duoLinks: [],
    feedbackMessages: [],
    subscriptions: [],
    transactions: [],
    payments: [],
    referralRewards: [],
    trialConsumedEmails: [],
    trialDeviceHashes: []
  };

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/alarms', alarmRoutes);
  app.use('/api/loved-ones', subscriberMiddleware, lovedOneRoutes);
  app.use('/api/duo', duoRoutes);
  app.use('/api/subscriptions', subscriptionRoutes);
  const server = app.listen(0);
  const { port } = server.address();

  const ownerToken = jwt.sign({ id: 'duo-owner', email: 'owner@example.com' }, JWT_SECRET, { expiresIn: '1h' });
  const partnerToken = jwt.sign({ id: 'duo-partner', email: 'partner@example.com' }, JWT_SECRET, { expiresIn: '1h' });
  const outsiderToken = jwt.sign({ id: 'outsider', email: 'outsider@example.com' }, JWT_SECRET, { expiresIn: '1h' });

  try {
    // 0. Duo plans remain 8700 NG / 13000 INTL and purchases stay blocked
    const plansRes = await fetch(`http://127.0.0.1:${port}/api/subscriptions/plans`);
    const plansJson = await plansRes.json();
    const duoPlan = plansJson.plans.find(p => p.id === 'pro_duo');
    assert.equal(duoPlan.priceNGN, 8700);
    assert.equal(duoPlan.priceNGNIntl, 13000);
    assert.equal(duoPlan.availableForPurchase, false);

    // 1. Owner creates single-use expiring code
    const inviteRes = await fetch(`http://127.0.0.1:${port}/api/duo/invite`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${ownerToken}` }
    });
    assert.equal(inviteRes.status, 201);
    const { code } = await inviteRes.json();
    assert.equal(code.length, 8);

    // Owner cannot accept own code
    const selfAccept = await fetch(`http://127.0.0.1:${port}/api/duo/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ code })
    });
    assert.equal(selfAccept.status, 400);

    // 2. Partner accepts code -> gets sponsored Pro access
    const acceptRes = await fetch(`http://127.0.0.1:${port}/api/duo/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${partnerToken}` },
      body: JSON.stringify({ code })
    });
    assert.equal(acceptRes.status, 200);

    // Single-use: outsider reusing the same code fails
    const reuseRes = await fetch(`http://127.0.0.1:${port}/api/duo/accept`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${outsiderToken}` },
      body: JSON.stringify({ code })
    });
    assert.equal(reuseRes.status, 404);

    // Partner's /api/auth/me reflects duoProActive: true and client planAccess treats partner as active (not Expired)
    const partnerMe = await fetch(`http://127.0.0.1:${port}/api/auth/me`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    });
    const partnerUserLinked = (await partnerMe.json()).user;
    assert.equal(partnerUserLinked.duoProActive, true);
    assert.equal(hasPremiumAccess(partnerUserLinked), true);
    assert.equal(isFreeTrialActive(partnerUserLinked), false);
    assert.equal(isFreeTrialExpired(partnerUserLinked), false);

    // 3. Owner dismisses an alarm + partner sends "I'm safe" check-in -> visible to each other only
    await fetch(`http://127.0.0.1:${port}/api/alarms/a1/dismiss`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({})
    });
    const pingRes = await fetch(`http://127.0.0.1:${port}/api/loved-ones/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${partnerToken}` },
      body: JSON.stringify({ status: 'MANUAL_PEACE_OF_MIND_PING', message: "I'm safe!" })
    });
    assert.equal(pingRes.status, 201);

    const partnerFeed = await (await fetch(`http://127.0.0.1:${port}/api/duo/feed`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    })).json();
    assert.equal(partnerFeed.partnerPings.length, 1);

    const outsiderFeed = await (await fetch(`http://127.0.0.1:${port}/api/duo/feed`, {
      headers: { Authorization: `Bearer ${outsiderToken}` }
    })).json();
    assert.equal(outsiderFeed.linked, false);
    assert.equal(outsiderFeed.partnerPings.length, 0);

    // 4. Owner turns sharing OFF -> partner no longer sees owner's pings
    await fetch(`http://127.0.0.1:${port}/api/duo/sharing`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ownerToken}` },
      body: JSON.stringify({ enabled: false })
    });
    const hiddenFeed = await (await fetch(`http://127.0.0.1:${port}/api/duo/feed`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    })).json();
    assert.equal(hiddenFeed.partnerSharingEnabled, false);
    assert.equal(hiddenFeed.partnerPings.length, 0);

    // 5. Partner unlinks -> immediately loses sponsored Pro access
    const unlinkRes = await fetch(`http://127.0.0.1:${port}/api/duo/unlink`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${partnerToken}` }
    });
    assert.equal(unlinkRes.status, 200);

    const partnerMeAfter = await (await fetch(`http://127.0.0.1:${port}/api/auth/me`, {
      headers: { Authorization: `Bearer ${partnerToken}` }
    })).json();
    assert.equal(partnerMeAfter.user.duoProActive, false);
    assert.equal(hasPremiumAccess(partnerMeAfter.user), false);
    assert.equal(isFreeTrialExpired(partnerMeAfter.user), true);

    const partnerPingAfter = await fetch(`http://127.0.0.1:${port}/api/loved-ones/ping`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${partnerToken}` },
      body: JSON.stringify({ message: 'Should be blocked' })
    });
    assert.equal(partnerPingAfter.status, 403);
  } finally {
    server.close();
    db.data = originalData;
    db.save = originalSave;
  }
});
