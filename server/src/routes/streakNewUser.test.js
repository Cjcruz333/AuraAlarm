import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import { db } from '../db.js';
import authRoutes from './auth.js';
import alarmRoutes from './alarms.js';
import statsRoutes from './stats.js';

test('Brand-new account starts at 0 streak, stats has no fixed 94/7/14/42, and dismiss counts at most 1/day (test alarms ignored)', async () => {
  const originalData = JSON.parse(JSON.stringify(db.data));
  const originalSave = db.save.bind(db);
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

  const app = express();
  app.use(express.json());
  app.use('/api/auth', authRoutes);
  app.use('/api/alarms', alarmRoutes);
  app.use('/api/stats', statsRoutes);
  const server = app.listen(0);
  const { port } = server.address();

  try {
    // 1. Register a brand-new user
    const regRes = await fetch(`http://127.0.0.1:${port}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'freshstreak',
        name: 'Fresh User',
        email: 'fresh-streak@example.com',
        password: 'Password123!'
      })
    });
    assert.equal(regRes.status, 201);
    const regJson = await regRes.json();
    assert.equal(regJson.user.streak, 0);
    assert.equal(regJson.user.bestStreak, 0);
    assert.equal(regJson.user.totalWakes, 0);

    const token = regJson.token;

    // 2. Stats dashboard for new user has 0 streak and null consistencyOverall (no 94/7/14/42)
    const statsRes = await fetch(`http://127.0.0.1:${port}/api/stats/dashboard`, {
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(statsRes.status, 200);
    const statsJson = await statsRes.json();
    assert.equal(statsJson.streak, 0);
    assert.equal(statsJson.bestStreak, 0);
    assert.equal(statsJson.totalWakes, 0);
    assert.equal(statsJson.consistencyOverall, null);

    // 3. Test alarm dismiss must NOT increment streak
    const testDismissRes = await fetch(`http://127.0.0.1:${port}/api/alarms/alarm-1/dismiss`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ isTest: true })
    });
    assert.equal(testDismissRes.status, 200);
    assert.equal(db.findOne('users', u => u.id === regJson.user.id).streak, 0);

    // 4. First real wake-up counts 1
    const firstDismissRes = await fetch(`http://127.0.0.1:${port}/api/alarms/alarm-1/dismiss`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({})
    });
    assert.equal(firstDismissRes.status, 200);
    const firstJson = await firstDismissRes.json();
    assert.equal(firstJson.streak, 1);

    // 5. Second real wake-up on the SAME day keeps streak at 1 (at most 1 per day)
    const secondDismissRes = await fetch(`http://127.0.0.1:${port}/api/alarms/alarm-1/dismiss`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({})
    });
    assert.equal(secondDismissRes.status, 200);
    const secondJson = await secondDismissRes.json();
    assert.equal(secondJson.streak, 1);
    assert.equal(secondJson.alreadyCountedToday, true);

    // 6. Snooze must NOT increment streak
    const snoozeRes = await fetch(`http://127.0.0.1:${port}/api/alarms/alarm-1/dismiss`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ isSnooze: true })
    });
    assert.equal(snoozeRes.status, 200);
    const snoozeJson = await snoozeRes.json();
    assert.equal(snoozeJson.ignored, true);
    assert.equal(db.findOne('users', u => u.id === regJson.user.id).streak, 1);

    // 7. Late sync of a dismissal from yesterday (in user's timezone) counts as a separate day without resetting streak or moving lastAwakeDate backwards
    const yesterdayIso = new Date(Date.now() - 86400000).toISOString();
    const lateRes = await fetch(`http://127.0.0.1:${port}/api/alarms/alarm-1/dismiss`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ dismissedAt: yesterdayIso, tzOffsetMinutes: 60 })
    });
    assert.equal(lateRes.status, 200);
    const lateJson = await lateRes.json();
    assert.equal(lateJson.streak, 2);
    assert.equal(lateJson.lastAwakeDate, firstJson.lastAwakeDate);

    // 8. Re-syncing that same yesterday dismissal is idempotent (at most once per day)
    const lateDupRes = await fetch(`http://127.0.0.1:${port}/api/alarms/alarm-1/dismiss`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`
      },
      body: JSON.stringify({ dismissedAt: yesterdayIso, tzOffsetMinutes: 60 })
    });
    assert.equal(lateDupRes.status, 200);
    const lateDupJson = await lateDupRes.json();
    assert.equal(lateDupJson.streak, 2);
    assert.equal(lateDupJson.alreadyCountedToday, true);
  } finally {
    server.close();
    db.data = originalData;
    db.save = originalSave;
  }
});
