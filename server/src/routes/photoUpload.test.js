import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { db, Database } from '../db.js';
import { JWT_SECRET } from '../middleware/auth.js';
import authRoutes, { MAX_PHOTO_BYTES, MAX_PHOTOS_PER_USER } from './auth.js';

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const HEIC_BYTES = Buffer.from([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00, 0x00]);
const TEXT_BYTES = Buffer.from('not an image file at all', 'utf8');

function makeToken(user) {
  return jwt.sign({ id: user.id, email: user.email, username: user.username }, JWT_SECRET, { expiresIn: '1h' });
}

function buildApp(targetDb = db) {
  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.get('/uploads/:name', async (req, res) => {
    const cleanName = path.basename(String(req.params.name || ''));
    if (!cleanName || cleanName !== req.params.name) return res.status(404).send('Not found');
    const photo = await targetDb.getPhoto(cleanName);
    if (!photo || !photo.buffer) return res.status(404).send('Not found');
    res.setHeader('Content-Type', photo.mimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return res.send(photo.buffer);
  });
  app.use('/uploads', (req, res) => res.status(404).send('Not found'));
  app.use('/api/auth', authRoutes);
  return app;
}

const withPhotoServer = async (fn) => {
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
    trialDeviceHashes: [],
    uploadedPhotos: []
  };

  const app = buildApp(db);
  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    await fn(baseUrl);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    db.data = originalData;
    db.save = originalSave;
  }
};

async function postPhoto(baseUrl, token, bytes, mime = 'image/jpeg', filename = 'portrait.jpg') {
  const form = new FormData();
  form.append('photo', new Blob([bytes], { type: mime }), filename);
  return fetch(`${baseUrl}/api/auth/upload-photo`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
}

test('Photo upload: valid JPEG & PNG, magic-byte validation, HEIC reject, oversize reject, per-user limit, 404, account delete', async () => {
  await withPhotoServer(async (baseUrl) => {
    const user = {
      id: 'photo-u1',
      username: 'photouser',
      email: 'photouser@example.com',
      isPro: true,
      proPlan: 'pro_lifetime',
      proExpiresAt: null,
      subscriptionStatus: 'active'
    };
    db.data.users.push(user);
    const token = makeToken(user);

    // 1. Valid JPEG upload
    const okRes = await postPhoto(baseUrl, token, JPEG_BYTES, 'image/jpeg', 'me.jpg');
    assert.equal(okRes.status, 200);
    const { photoUrl } = await okRes.json();
    assert.match(photoUrl, /^\/uploads\/photo-[0-9a-f-]+\.jpg$/);

    // Stored in uploadedPhotos, NOT inside user record
    assert.equal(db.data.uploadedPhotos.length, 1);
    assert.equal(user.photoUrl, undefined);

    // Served via GET /uploads/:name with headers
    const getRes = await fetch(`${baseUrl}${photoUrl}`);
    assert.equal(getRes.status, 200);
    assert.equal(getRes.headers.get('content-type'), 'image/jpeg');
    assert.equal(getRes.headers.get('cross-origin-resource-policy'), 'cross-origin');
    const fetchedBuf = Buffer.from(await getRes.arrayBuffer());
    assert.deepEqual(fetchedBuf, JPEG_BYTES);

    // 2. Wrong file type disguised as image/jpeg -> 400
    const badRes = await postPhoto(baseUrl, token, TEXT_BYTES, 'image/jpeg', 'fake.jpg');
    assert.equal(badRes.status, 400);
    assert.match((await badRes.json()).error, /Only JPEG, PNG, and WebP/i);

    // HEIC rejected with clear message
    const heicRes = await postPhoto(baseUrl, token, HEIC_BYTES, 'image/heic', 'iphone.heic');
    assert.equal(heicRes.status, 400);
    assert.match((await heicRes.json()).error, /HEIC/i);

    // 3. Oversize (> 1 MB) -> 400
    const bigBuf = Buffer.concat([JPEG_BYTES, Buffer.alloc(MAX_PHOTO_BYTES + 100)]);
    const bigRes = await postPhoto(baseUrl, token, bigBuf, 'image/jpeg', 'huge.jpg');
    assert.equal(bigRes.status, 400);
    assert.match((await bigRes.json()).error, /1 MB/i);

    // 4. Missing photo returns 404 (and /uploads without filename returns 404)
    const missRes = await fetch(`${baseUrl}/uploads/photo-does-not-exist.jpg`);
    assert.equal(missRes.status, 404);
    const dirRes = await fetch(`${baseUrl}/uploads`);
    assert.equal(dirRes.status, 404);

    // 5. Per-user limit (MAX_PHOTOS_PER_USER = 10)
    for (let i = 1; i < MAX_PHOTOS_PER_USER; i++) {
      const r = await postPhoto(baseUrl, token, PNG_BYTES, 'image/png', `p${i}.png`);
      assert.equal(r.status, 200);
    }
    const overLimitRes = await postPhoto(baseUrl, token, PNG_BYTES, 'image/png', 'over.png');
    assert.equal(overLimitRes.status, 400);
    assert.match((await overLimitRes.json()).error, /limit reached/i);

    // 6. Deleting account removes all user photos and GET returns 404
    const delRes = await fetch(`${baseUrl}/api/auth/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(delRes.status, 200);
    assert.equal(db.data.uploadedPhotos.length, 0);
    const afterDelGet = await fetch(`${baseUrl}${photoUrl}`);
    assert.equal(afterDelGet.status, 404);
  });
});

test('Photo survives simulated server restart when loaded from Database storage', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'aura-photo-restart-'));
  try {
    const db1 = new Database({ dataDir: tmpDir, databaseUrl: '', pool: null });
    await db1.savePhoto({
      filename: 'photo-restart-test.jpg',
      userId: 'u-restart',
      mimeType: 'image/jpeg',
      buffer: JPEG_BYTES
    });

    // Simulate server restart with a brand-new Database instance reading the same persisted store
    const db2 = new Database({ dataDir: tmpDir, databaseUrl: '', pool: null });
    const app = buildApp(db2);
    const server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const { port } = server.address();
    try {
      const res = await fetch(`http://127.0.0.1:${port}/uploads/photo-restart-test.jpg`);
      assert.equal(res.status, 200);
      assert.deepEqual(Buffer.from(await res.arrayBuffer()), JPEG_BYTES);
    } finally {
      await new Promise((resolve) => server.close(resolve));
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
