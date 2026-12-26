import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { JWT_SECRET, adminMiddleware } from '../middleware/auth.js';
import subscriptionRoutes from './subscriptions.js';
import worker from '../../../proxy-test/worker.js';

test('Region pricing trusts x-proxy-country only with valid PROXY_COUNTRY_SECRET and keeps direct cf-ipcountry working', async () => {
  const prevSecret = process.env.PROXY_COUNTRY_SECRET;
  process.env.PROXY_COUNTRY_SECRET = 'test-shared-proxy-secret-123';

  const app = express();
  app.use(express.json());
  app.use('/api/subscriptions', subscriptionRoutes);
  const server = app.listen(0);
  const { port } = server.address();

  try {
    // 1. Valid shared secret + US country -> INTL (8700)
    const usRes = await fetch(`http://127.0.0.1:${port}/api/subscriptions/plans`, {
      headers: {
        'x-proxy-secret': 'test-shared-proxy-secret-123',
        'x-proxy-country': 'US'
      }
    });
    assert.equal(usRes.status, 200);
    const usBody = await usRes.json();
    assert.equal(usBody.pricingRegion, 'INTL');
    assert.equal(usBody.countrySource, 'cf-proxy');
    assert.equal(usBody.plans.find(p => p.id === 'pro_monthly').checkoutPriceNGN, 8700);

    // 2. Spoofed secret -> ignored, falls back to NG (5800)
    const spoofRes = await fetch(`http://127.0.0.1:${port}/api/subscriptions/plans`, {
      headers: {
        'x-proxy-secret': 'wrong-secret',
        'x-proxy-country': 'US'
      }
    });
    assert.equal(spoofRes.status, 200);
    const spoofBody = await spoofRes.json();
    assert.equal(spoofBody.pricingRegion, 'NG');
    assert.equal(spoofBody.countrySource, 'default');
    assert.equal(spoofBody.plans.find(p => p.id === 'pro_monthly').checkoutPriceNGN, 5800);

    // 3. Direct Render request with cf-ipcountry (no proxy secret) -> still works
    const directRes = await fetch(`http://127.0.0.1:${port}/api/subscriptions/plans`, {
      headers: { 'cf-ipcountry': 'GB' }
    });
    assert.equal(directRes.status, 200);
    const directBody = await directRes.json();
    assert.equal(directBody.pricingRegion, 'INTL');
    assert.equal(directBody.countrySource, 'cf-ipcountry');
    assert.equal(directBody.plans.find(p => p.id === 'pro_monthly').checkoutPriceNGN, 8700);
  } finally {
    server.close();
    if (prevSecret === undefined) delete process.env.PROXY_COUNTRY_SECRET;
    else process.env.PROXY_COUNTRY_SECRET = prevSecret;
  }
});

test('Cloudflare Worker forwards /api/* and /uploads/*, blocks others, enforces CORS, no-store, and strips spoofed proxy headers', async () => {
  const originalData = JSON.parse(JSON.stringify(db.data));
  const originalSave = db.save.bind(db);
  const originalFetch = globalThis.fetch;
  db.save = () => {};
  db.data = {
    ...originalData,
    users: [
      { id: 'admin-1', email: 'okeke12347@gmail.com', role: 'admin', isPro: true },
      { id: 'user-1', email: 'user@example.com', role: 'user', isPro: false }
    ]
  };

  const app = express();
  app.use(express.json());
  app.use('/api/subscriptions', subscriptionRoutes);
  app.post('/api/auth/login', (req, res) => {
    res.json({ ok: true, receivedEmail: req.body?.login || '' });
  });
  app.get('/uploads/receipts/:name', adminMiddleware, (req, res) => {
    res.setHeader('Content-Type', 'image/png');
    res.send(Buffer.from('PNG_DATA'));
  });
  app.get('/uploads/:name', (req, res) => {
    res.setHeader('Content-Type', 'image/jpeg');
    res.send(Buffer.from('JPG_DATA'));
  });
  app.get('/auraalarm.apk', (req, res) => {
    res.setHeader('Content-Type', 'application/octet-stream');
    res.send(Buffer.from('PK_FAKE_APK_BYTES'));
  });

  const server = app.listen(0);
  const { port } = server.address();
  const prevSecret = process.env.PROXY_COUNTRY_SECRET;
  process.env.PROXY_COUNTRY_SECRET = 'worker-secret-xyz';

  // Route Worker's upstream fetch to local Express server while inspecting injected headers
  const capturedUpstreamHeaders = [];
  globalThis.fetch = async (url, init = {}) => {
    const u = new URL(url);
    assert.equal(u.origin, 'https://auraalarm.onrender.com');
    capturedUpstreamHeaders.push(Object.fromEntries(new Headers(init.headers).entries()));
    return originalFetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`, init);
  };

  const adminToken = jwt.sign({ id: 'admin-1', email: 'okeke12347@gmail.com' }, JWT_SECRET, { expiresIn: '1h' });
  const userToken = jwt.sign({ id: 'user-1', email: 'user@example.com' }, JWT_SECRET, { expiresIn: '1h' });

  try {
    // 1. Non-/api,/uploads path returns 404
    const notFoundRes = await worker.fetch(new Request('https://worker.example/secret.html'), { PROXY_COUNTRY_SECRET: 'worker-secret-xyz' });
    assert.equal(notFoundRes.status, 404);

    // 2. OPTIONS CORS preflight returns 204
    const preflightRes = await worker.fetch(new Request('https://worker.example/api/auth/login', { method: 'OPTIONS' }), {});
    assert.equal(preflightRes.status, 204);
    assert.equal(preflightRes.headers.get('access-control-allow-origin'), '*');

    // 3. POST /api/auth/login forwards body and prevents header spoofing
    const loginReq = new Request('https://worker.example/api/auth/login', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-proxy-secret': 'spoof',
        'x-proxy-country': 'FR'
      },
      body: JSON.stringify({ login: 'test@example.com' })
    });
    loginReq.cf = { country: 'US' };
    const loginRes = await worker.fetch(loginReq, { PROXY_COUNTRY_SECRET: 'worker-secret-xyz' });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.headers.get('cache-control'), 'no-store, private');
    const loginJson = await loginRes.json();
    assert.equal(loginJson.receivedEmail, 'test@example.com');
    assert.equal(capturedUpstreamHeaders[0]['x-proxy-secret'], 'worker-secret-xyz');
    assert.equal(capturedUpstreamHeaders[0]['x-proxy-country'], 'US');

    // 4. Admin receipt access succeeds; normal user gets 403; never cached
    const adminReceiptRes = await worker.fetch(
      new Request('https://worker.example/uploads/receipts/r1.png', { headers: { Authorization: `Bearer ${adminToken}` } }),
      { PROXY_COUNTRY_SECRET: 'worker-secret-xyz' }
    );
    assert.equal(adminReceiptRes.status, 200);
    assert.equal(adminReceiptRes.headers.get('cache-control'), 'no-store, private');

    const userReceiptRes = await worker.fetch(
      new Request('https://worker.example/uploads/receipts/r1.png', { headers: { Authorization: `Bearer ${userToken}` } }),
      { PROXY_COUNTRY_SECRET: 'worker-secret-xyz' }
    );
    assert.equal(userReceiptRes.status, 403);

    // 5. Public photo upload path forwards cleanly
    const photoRes = await worker.fetch(
      new Request('https://worker.example/uploads/photo-1.jpg'),
      { PROXY_COUNTRY_SECRET: 'worker-secret-xyz' }
    );
    assert.equal(photoRes.status, 200);

    // 6. Both price regions through Worker (NG vs US)
    const ngPlansReq = new Request('https://worker.example/api/subscriptions/plans');
    ngPlansReq.cf = { country: 'NG' };
    const ngPlansRes = await worker.fetch(ngPlansReq, { PROXY_COUNTRY_SECRET: 'worker-secret-xyz' });
    const ngPlans = await ngPlansRes.json();
    assert.equal(ngPlans.pricingRegion, 'NG');
    assert.equal(ngPlans.plans.find(p => p.id === 'pro_monthly').checkoutPriceNGN, 5800);

    const usPlansReq = new Request('https://worker.example/api/subscriptions/plans');
    usPlansReq.cf = { country: 'US' };
    const usPlansRes = await worker.fetch(usPlansReq, { PROXY_COUNTRY_SECRET: 'worker-secret-xyz' });
    const usPlans = await usPlansRes.json();
    assert.equal(usPlans.pricingRegion, 'INTL');
    assert.equal(usPlans.plans.find(p => p.id === 'pro_monthly').checkoutPriceNGN, 8700);

    // 7. GET and HEAD /auraalarm.apk stream with APK content type; POST rejected
    const apkGetRes = await worker.fetch(new Request('https://worker.example/auraalarm.apk'), {});
    assert.equal(apkGetRes.status, 200);
    assert.equal(apkGetRes.headers.get('content-type'), 'application/vnd.android.package-archive');
    assert.equal(apkGetRes.headers.get('content-disposition'), 'attachment; filename="auraalarm.apk"');
    assert.equal(await apkGetRes.text(), 'PK_FAKE_APK_BYTES');

    const apkHeadRes = await worker.fetch(new Request('https://worker.example/auraalarm.apk', { method: 'HEAD' }), {});
    assert.equal(apkHeadRes.status, 200);
    assert.equal(apkHeadRes.headers.get('content-type'), 'application/vnd.android.package-archive');

    const apkPostRes = await worker.fetch(new Request('https://worker.example/auraalarm.apk', { method: 'POST' }), {});
    assert.equal(apkPostRes.status, 404);
  } finally {
    globalThis.fetch = originalFetch;
    server.close();
    db.data = originalData;
    db.save = originalSave;
    if (prevSecret === undefined) delete process.env.PROXY_COUNTRY_SECRET;
    else process.env.PROXY_COUNTRY_SECRET = prevSecret;
  }
});
