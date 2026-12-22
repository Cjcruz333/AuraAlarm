import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import path from 'node:path';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { JWT_SECRET, adminMiddleware } from '../middleware/auth.js';
import authRoutes from './auth.js';
import subscriptionRoutes, {
  MAX_RECEIPT_BYTES,
  MAX_RECEIPTS_PER_USER,
  detectReceiptMimeType
} from './subscriptions.js';

const JPEG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);
const PDF_BYTES = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF', 'utf8');
const TEXT_BYTES = Buffer.from('not a real image or pdf', 'utf8');

function makeToken(user) {
  return jwt.sign({ id: user.id, email: user.email, username: user.username }, JWT_SECRET, { expiresIn: '1h' });
}

const withReceiptServer = async (fn) => {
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
    uploadedPhotos: [],
    uploadedReceipts: []
  };

  const app = express();
  app.use(express.json({ limit: '15mb' }));
  app.get('/uploads/receipts/:name', adminMiddleware, async (req, res) => {
    const cleanName = path.basename(String(req.params.name || ''));
    if (!cleanName || cleanName !== req.params.name || cleanName.includes('..')) {
      return res.status(404).send('Not found');
    }
    const receipt = await db.getReceipt(cleanName);
    if (!receipt || !receipt.buffer) {
      return res.status(404).send('Receipt not found');
    }
    res.setHeader('Content-Type', receipt.mimeType || 'image/jpeg');
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    return res.send(receipt.buffer);
  });
  app.use('/uploads/receipts', adminMiddleware, (req, res) => res.status(404).send('Not found'));
  app.use('/api/auth', authRoutes);
  app.use('/api/subscriptions', subscriptionRoutes);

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

async function postReceipt(baseUrl, token, bytes, mime = 'image/jpeg', filename = 'receipt.jpg') {
  const form = new FormData();
  form.append('receipt', new Blob([bytes], { type: mime }), filename);
  return fetch(`${baseUrl}/api/subscriptions/upload-receipt`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}` },
    body: form
  });
}

test('Receipts: valid JPEG/PDF, magic-byte validation, 3 MB cap, 20 limit, admin-only GET, 404, account delete', async () => {
  await withReceiptServer(async (baseUrl) => {
    const admin = { id: 'rcpt-admin', username: 'admin', email: 'okeke12347@gmail.com', isAdmin: true };
    const user = { id: 'rcpt-u1', username: 'buyer', email: 'buyer@example.com', isPro: false };
    db.data.users.push(admin, user);
    const adminToken = makeToken(admin);
    const userToken = makeToken(user);

    // 1. Valid JPEG (matches client canvas-resized JPEG magic bytes)
    assert.equal(detectReceiptMimeType(JPEG_BYTES).mime, 'image/jpeg');
    const jpgRes = await postReceipt(baseUrl, userToken, JPEG_BYTES, 'image/jpeg', 'receipt.jpg');
    assert.equal(jpgRes.status, 200);
    const jpgJson = await jpgRes.json();
    assert.match(jpgJson.receiptUrl, /^\/uploads\/receipts\/proof-[0-9a-f-]+\.jpg$/);
    assert.equal(db.data.uploadedReceipts.length, 1);

    // 2. Valid PDF
    const pdfRes = await postReceipt(baseUrl, userToken, PDF_BYTES, 'application/pdf', 'bank.pdf');
    assert.equal(pdfRes.status, 200);
    const pdfJson = await pdfRes.json();
    assert.match(pdfJson.receiptUrl, /^\/uploads\/receipts\/proof-[0-9a-f-]+\.pdf$/);

    // 3. Wrong file type disguised as image/jpeg -> 400
    const badRes = await postReceipt(baseUrl, userToken, TEXT_BYTES, 'image/jpeg', 'fake.jpg');
    assert.equal(badRes.status, 400);
    assert.match((await badRes.json()).error, /Unsupported file type/i);

    // 4. Oversize (> 3 MB) -> 400
    const bigBuf = Buffer.concat([JPEG_BYTES, Buffer.alloc(MAX_RECEIPT_BYTES + 100)]);
    const bigRes = await postReceipt(baseUrl, userToken, bigBuf, 'image/jpeg', 'huge.jpg');
    assert.equal(bigRes.status, 400);
    assert.match((await bigRes.json()).error, /3 MB/i);

    // 5. Admin can read receipt with private/no-store/nosniff headers
    const adminGet = await fetch(`${baseUrl}${jpgJson.receiptUrl}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(adminGet.status, 200);
    assert.equal(adminGet.headers.get('content-type'), 'image/jpeg');
    assert.equal(adminGet.headers.get('cache-control'), 'private, no-store');
    assert.equal(adminGet.headers.get('x-content-type-options'), 'nosniff');
    assert.deepEqual(Buffer.from(await adminGet.arrayBuffer()), JPEG_BYTES);

    // 6. Normal user gets 403
    const userGet = await fetch(`${baseUrl}${jpgJson.receiptUrl}`, {
      headers: { Authorization: `Bearer ${userToken}` }
    });
    assert.equal(userGet.status, 403);

    // 7. No login gets 401
    const anonGet = await fetch(`${baseUrl}${jpgJson.receiptUrl}`);
    assert.equal(anonGet.status, 401);

    // 8. Missing receipt returns clean 404 for admin
    const missGet = await fetch(`${baseUrl}/uploads/receipts/proof-does-not-exist.jpg`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(missGet.status, 404);

    // 9. Per-user limit (MAX_RECEIPTS_PER_USER = 20)
    for (let i = 2; i < MAX_RECEIPTS_PER_USER; i++) {
      const r = await postReceipt(baseUrl, userToken, JPEG_BYTES, 'image/jpeg', `r${i}.jpg`);
      assert.equal(r.status, 200);
    }
    const overLimit = await postReceipt(baseUrl, userToken, JPEG_BYTES, 'image/jpeg', 'over.jpg');
    assert.equal(overLimit.status, 400);
    assert.match((await overLimit.json()).error, /limit reached/i);

    // 10. Deleting account removes stored receipts
    const delRes = await fetch(`${baseUrl}/api/auth/account`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${userToken}` }
    });
    assert.equal(delRes.status, 200);
    assert.equal(db.data.uploadedReceipts.length, 0);
    const afterDel = await fetch(`${baseUrl}${jpgJson.receiptUrl}`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(afterDel.status, 404);
  });
});
