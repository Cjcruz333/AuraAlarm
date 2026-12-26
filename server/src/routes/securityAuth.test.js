import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { JWT_SECRET, subscriberMiddleware } from '../middleware/auth.js';
import lovedOneRoutes from './lovedones.js';
import feedbackRoutes from './feedback.js';

test('Security: /api/loved-ones/status/:userId and /api/feedback/list require auth and permission', async () => {
  const originalData = JSON.parse(JSON.stringify(db.data));
  const originalSave = db.save.bind(db);
  db.save = () => {};
  db.data = {
    ...originalData,
    users: [
      { id: 'u1', email: 'u1@example.com', role: 'user', isPro: true, subscriptionStatus: 'active', proExpiresAt: new Date(Date.now() + 86400000).toISOString(), streak: 3 },
      { id: 'u2', email: 'u2@example.com', role: 'user', isPro: true, subscriptionStatus: 'active', proExpiresAt: new Date(Date.now() + 86400000).toISOString(), streak: 1 },
      { id: 'admin-1', email: 'okeke12347@gmail.com', role: 'admin', isPro: true }
    ],
    feedbackMessages: [
      { id: 'f1', email: 'secret@example.com', message: 'Private feedback' }
    ]
  };

  const app = express();
  app.use(express.json());
  app.use('/api/loved-ones', subscriberMiddleware, lovedOneRoutes);
  app.use('/api/feedback', feedbackRoutes);
  const server = app.listen(0);
  const { port } = server.address();

  const u1Token = jwt.sign({ id: 'u1', email: 'u1@example.com' }, JWT_SECRET, { expiresIn: '1h' });
  const u2Token = jwt.sign({ id: 'u2', email: 'u2@example.com' }, JWT_SECRET, { expiresIn: '1h' });
  const adminToken = jwt.sign({ id: 'admin-1', email: 'okeke12347@gmail.com' }, JWT_SECRET, { expiresIn: '1h' });

  try {
    // Unauthenticated status -> 401
    const unauthStatus = await fetch(`http://127.0.0.1:${port}/api/loved-ones/status/u1`);
    assert.equal(unauthStatus.status, 401);

    // Wrong user status -> 403
    const otherStatus = await fetch(`http://127.0.0.1:${port}/api/loved-ones/status/u1`, {
      headers: { Authorization: `Bearer ${u2Token}` }
    });
    assert.equal(otherStatus.status, 403);

    // Owner status -> 200
    const ownStatus = await fetch(`http://127.0.0.1:${port}/api/loved-ones/status/u1`, {
      headers: { Authorization: `Bearer ${u1Token}` }
    });
    assert.equal(ownStatus.status, 200);

    // Feedback list: unauth -> 401, normal user -> 403, admin -> 200
    const unauthFb = await fetch(`http://127.0.0.1:${port}/api/feedback/list`);
    assert.equal(unauthFb.status, 401);

    const userFb = await fetch(`http://127.0.0.1:${port}/api/feedback/list`, {
      headers: { Authorization: `Bearer ${u1Token}` }
    });
    assert.equal(userFb.status, 403);

    const adminFb = await fetch(`http://127.0.0.1:${port}/api/feedback/list`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(adminFb.status, 200);
    const fbJson = await adminFb.json();
    assert.equal(fbJson.total, 1);
  } finally {
    server.close();
    db.data = originalData;
    db.save = originalSave;
  }
});
