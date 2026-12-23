import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import crypto from 'node:crypto';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { JWT_SECRET } from '../middleware/auth.js';
import subscriptionRoutes, { SUBSCRIPTION_PLANS, grantCardProSubscription, getPriceInCurrency } from './subscriptions.js';

const TEST_PAYSTACK_SECRET = 'sk_test_unit_test_secret_not_real';
const TEST_WEBHOOK_SECRET = 'whsec_test_unit_signing_secret_not_real';

function signWebhook(bodyString, secret = TEST_PAYSTACK_SECRET) {
  return crypto.createHmac('sha512', secret).update(bodyString).digest('hex');
}

function signNewWebhook(bodyString, timestampSec, secret = TEST_WEBHOOK_SECRET, keyId = 'key_1') {
  const hex = crypto.createHmac('sha512', secret).update(`${timestampSec}.${bodyString}`).digest('hex');
  return `t=${timestampSec},v1=${keyId}:${hex}`;
}

function makeToken(user) {
  return jwt.sign({ id: user.id, email: user.email, username: user.username }, JWT_SECRET, { expiresIn: '1h' });
}

const withPaystackServer = async (fn) => {
  const originalData = JSON.parse(JSON.stringify(db.data));
  const originalSave = db.save.bind(db);
  const originalSecret = process.env.PAYSTACK_SECRET_KEY;
  const originalWebhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  const originalFetch = global.fetch;

  process.env.PAYSTACK_SECRET_KEY = TEST_PAYSTACK_SECRET;
  delete process.env.PAYSTACK_WEBHOOK_SECRET;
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
  app.use(express.json({
    limit: '15mb',
    verify: (req, res, buf) => {
      req.rawBody = buf;
    }
  }));
  app.use('/api/subscriptions', subscriptionRoutes);

  const server = await new Promise((resolve) => {
    const s = app.listen(0, '127.0.0.1', () => resolve(s));
  });
  const { port } = server.address();
  const baseUrl = `http://127.0.0.1:${port}/api/subscriptions`;

  try {
    await fn({ baseUrl, originalFetch });
  } finally {
    global.fetch = originalFetch;
    if (originalSecret === undefined) delete process.env.PAYSTACK_SECRET_KEY;
    else process.env.PAYSTACK_SECRET_KEY = originalSecret;
    if (originalWebhookSecret === undefined) delete process.env.PAYSTACK_WEBHOOK_SECRET;
    else process.env.PAYSTACK_WEBHOOK_SECRET = originalWebhookSecret;
    await new Promise((resolve) => server.close(resolve));
    db.data = originalData;
    db.save = originalSave;
  }
};

test('grantCardProSubscription sets the exact same user fields as /admin/approve for pro_monthly, pro_duo, and pro_lifetime', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    const adminUser = { id: 'admin-1', email: 'okeke12347@gmail.com', username: 'admin', isAdmin: true };
    const adminToken = makeToken(adminUser);

    for (const plan of SUBSCRIPTION_PLANS) {
      const bankUser = {
        id: `bank-${plan.id}`,
        email: `bank-${plan.id}@example.com`,
        username: `bank_${plan.id}`,
        isPro: false,
        proPlan: 'free',
        proPlanName: 'Free Tier',
        proBadge: 'FREE',
        proSubscribedAt: null,
        proExpiresAt: null,
        subscriptionStatus: 'pending_verification',
        pendingPlan: plan.name,
        pendingReference: `BANK_${plan.id}`
      };
      const cardUser = {
        ...bankUser,
        id: `card-${plan.id}`,
        email: `card-${plan.id}@example.com`,
        username: `card_${plan.id}`
      };
      db.data.users.push(adminUser, bankUser, cardUser);
      db.data.transactions.push({
        id: `proof-${plan.id}`,
        userId: bankUser.id,
        planId: plan.id,
        planName: plan.name,
        amount: plan.priceNGN,
        currency: 'NGN',
        transactionReference: `BANK_${plan.id}`,
        status: 'pending_verification',
        createdAt: new Date().toISOString()
      });

      const approveRes = await fetch(`${baseUrl}/admin/approve`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`
        },
        body: JSON.stringify({ proofId: `proof-${plan.id}` })
      });
      assert.equal(approveRes.status, 200);
      const approveJson = await approveRes.json();

      await grantCardProSubscription({ user: cardUser, plan, now: new Date() });
      const updatedBank = db.findOne('users', u => u.id === bankUser.id);
      const updatedCard = db.findOne('users', u => u.id === cardUser.id);

      assert.equal(updatedCard.isPro, approveJson.user.isPro);
      assert.equal(updatedCard.proPlan, updatedBank.proPlan);
      assert.equal(updatedCard.proPlanName, updatedBank.proPlanName);
      assert.equal(updatedCard.proBadge, updatedBank.proBadge);
      assert.equal(updatedCard.subscriptionStatus, updatedBank.subscriptionStatus);
      assert.equal(updatedCard.pendingPlan, updatedBank.pendingPlan);
      assert.equal(updatedCard.pendingReference, updatedBank.pendingReference);
      assert.ok(updatedCard.proSubscribedAt);
      assert.ok(updatedCard.firstProSubscribedAt);

      if (plan.interval === 'lifetime') {
        assert.equal(updatedCard.proExpiresAt, null);
        assert.equal(updatedBank.proExpiresAt, null);
      } else {
        const diffMs = Math.abs(Date.parse(updatedCard.proExpiresAt) - Date.parse(updatedBank.proExpiresAt));
        assert.ok(diffMs < 5000);
      }
    }
  });
});

test('POST /process-card is disabled (410)', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    const user = { id: 'u1', email: 'u1@example.com', username: 'u1' };
    db.data.users.push(user);
    const res = await fetch(`${baseUrl}/process-card`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${makeToken(user)}`
      },
      body: JSON.stringify({ planId: 'pro_monthly', paystackReference: 'ref_old' })
    });
    assert.equal(res.status, 410);
  });
});

test('Paystack webhook rejects invalid signature (401)', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    const user = { id: 'u2', email: 'u2@example.com', username: 'u2', isPro: false };
    db.data.users.push(user);
    const body = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'ref_bad_sig',
        status: 'success',
        amount: 580000,
        currency: 'NGN',
        metadata: { userId: user.id, planId: 'pro_monthly' }
      }
    });
    const res = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-paystack-signature': 'wrong-signature'
      },
      body
    });
    assert.equal(res.status, 401);
    assert.equal(db.findOne('users', u => u.id === user.id).isPro, false);
  });
});

test('Paystack webhook grants Pro on valid signature and ignores duplicate events', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    const user = { id: 'u3', email: 'u3@example.com', username: 'u3', isPro: false };
    db.data.users.push(user);
    db.data.transactions.push({
      id: 'tx-3',
      reference: 'ref_valid_1',
      userId: user.id,
      planId: 'pro_monthly',
      amount: 5800,
      currency: 'NGN',
      status: 'pending_gateway',
      createdAt: new Date().toISOString()
    });

    const body = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'ref_valid_1',
        status: 'success',
        amount: 580000,
        currency: 'NGN',
        metadata: { userId: user.id, planId: 'pro_monthly' }
      }
    });
    const sig = signWebhook(body);

    const res1 = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': sig },
      body
    });
    assert.equal(res1.status, 200);
    const json1 = await res1.json();
    assert.equal(json1.alreadyProcessed, false);
    assert.equal(db.findOne('users', u => u.id === user.id).isPro, true);

    const res2 = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': sig },
      body
    });
    assert.equal(res2.status, 200);
    const json2 = await res2.json();
    assert.equal(json2.alreadyProcessed, true);
    assert.equal(db.data.transactions.filter(t => t.reference === 'ref_valid_1').length, 1);
  });
});

test('Paystack webhook rejects wrong amount and wrong currency', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    const user = { id: 'u4', email: 'u4@example.com', username: 'u4', isPro: false };
    db.data.users.push(user);

    const badAmountBody = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'ref_bad_amt',
        status: 'success',
        amount: 1000, // too low
        currency: 'NGN',
        metadata: { userId: user.id, planId: 'pro_monthly' }
      }
    });
    const r1 = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signWebhook(badAmountBody) },
      body: badAmountBody
    });
    assert.equal(r1.status, 200);
    assert.equal((await r1.json()).ignored, true);
    assert.equal(db.findOne('users', u => u.id === user.id).isPro, false);

    const badCurrencyBody = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'ref_bad_curr',
        status: 'success',
        amount: 580000,
        currency: 'USD',
        metadata: { userId: user.id, planId: 'pro_monthly' }
      }
    });
    const r2 = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signWebhook(badCurrencyBody) },
      body: badCurrencyBody
    });
    assert.equal(r2.status, 200);
    assert.equal((await r2.json()).ignored, true);
    assert.equal(db.findOne('users', u => u.id === user.id).isPro, false);
  });
});

test('Paystack verify blocks wrong user (403) and handles concurrent webhook + verify safely', async () => {
  await withPaystackServer(async ({ baseUrl, originalFetch }) => {
    const userA = { id: 'uA', email: 'a@example.com', username: 'usera', isPro: false };
    const userB = { id: 'uB', email: 'b@example.com', username: 'userb', isPro: false };
    db.data.users.push(userA, userB);
    db.data.transactions.push({
      id: 'tx-concurrent',
      reference: 'ref_conc_1',
      userId: userA.id,
      planId: 'pro_monthly',
      amount: 5800,
      currency: 'NGN',
      status: 'pending_gateway',
      createdAt: new Date().toISOString()
    });

    // Wrong user B tries to verify User A's reference
    const wrongRes = await originalFetch(`${baseUrl}/paystack/verify`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${makeToken(userB)}`
      },
      body: JSON.stringify({ reference: 'ref_conc_1' })
    });
    assert.equal(wrongRes.status, 403);
    assert.equal(db.findOne('users', u => u.id === userB.id).isPro, false);

    // Mock Paystack verify endpoint for User A while firing webhook concurrently
    global.fetch = async (url, opts) => {
      if (String(url).startsWith('https://api.paystack.co/transaction/verify/')) {
        return {
          ok: true,
          json: async () => ({
            status: true,
            data: {
              reference: 'ref_conc_1',
              status: 'success',
              amount: 580000,
              currency: 'NGN',
              metadata: { userId: userA.id, planId: 'pro_monthly' }
            }
          })
        };
      }
      return originalFetch(url, opts);
    };

    const webhookBody = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'ref_conc_1',
        status: 'success',
        amount: 580000,
        currency: 'NGN',
        metadata: { userId: userA.id, planId: 'pro_monthly' }
      }
    });

    const [verifyRes, webhookRes] = await Promise.all([
      originalFetch(`${baseUrl}/paystack/verify`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${makeToken(userA)}`
        },
        body: JSON.stringify({ reference: 'ref_conc_1' })
      }),
      originalFetch(`${baseUrl}/paystack-webhook`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-paystack-signature': signWebhook(webhookBody)
        },
        body: webhookBody
      })
    ]);

    assert.equal(verifyRes.status, 200);
    assert.equal(webhookRes.status, 200);
    const vJson = await verifyRes.json();
    const wJson = await webhookRes.json();
    // Exactly one granted Pro, the other saw alreadyProcessed: true
    assert.notEqual(vJson.alreadyProcessed, wJson.alreadyProcessed);
    assert.equal(db.findOne('users', u => u.id === userA.id).isPro, true);
  });
});

test('User paying twice preserves firstProSubscribedAt cleanly', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    const user = { id: 'u5', email: 'u5@example.com', username: 'u5', isPro: false };
    db.data.users.push(user);

    const body1 = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'ref_twice_1',
        status: 'success',
        amount: 580000,
        currency: 'NGN',
        metadata: { userId: user.id, planId: 'pro_monthly' }
      }
    });
    const r1 = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signWebhook(body1) },
      body: body1
    });
    assert.equal(r1.status, 200);
    const firstDate = db.findOne('users', u => u.id === user.id).firstProSubscribedAt;

    const body2 = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: 'ref_twice_2',
        status: 'success',
        amount: 7110000,
        currency: 'NGN',
        metadata: { userId: user.id, planId: 'pro_lifetime' }
      }
    });
    const r2 = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signWebhook(body2) },
      body: body2
    });
    assert.equal(r2.status, 200);
    const updated = db.findOne('users', u => u.id === user.id);
    assert.equal(updated.proPlan, 'pro_lifetime');
    assert.equal(updated.proExpiresAt, null);
    assert.equal(updated.firstProSubscribedAt, firstDate);
  });
});

test('card initialize amount equals bank proof amount for all 3 plans (5800, 8700, 71100)', async () => {
  await withPaystackServer(async ({ baseUrl, originalFetch }) => {
    const user = { id: 'u6', email: 'u6@example.com', username: 'u6', isPro: false };
    db.data.users.push(user);
    const token = makeToken(user);
    const expectedAmounts = {
      pro_monthly: 5800,
      pro_duo: 8700,
      pro_lifetime: 71100
    };

    for (const plan of SUBSCRIPTION_PLANS.filter(p => p.availableForPurchase !== false)) {
      const proofRes = await originalFetch(`${baseUrl}/submit-proof`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          planId: plan.id,
          currency: 'NGN',
          senderName: 'Test Sender',
          senderBank: 'Fidelity Bank',
          transactionReference: `PROOF_${plan.id}_1234`
        })
      });
      assert.equal(proofRes.status, 200);
      const proofJson = await proofRes.json();

      let initializedAmountKobo = null;
      let initializedChannels = null;
      global.fetch = async (url, opts) => {
        if (String(url) === 'https://api.paystack.co/transaction/initialize') {
          const sent = JSON.parse(opts.body);
          initializedAmountKobo = sent.amount;
          initializedChannels = sent.channels;
          return {
            ok: true,
            json: async () => ({
              status: true,
              data: { authorization_url: `https://checkout.paystack.com/${sent.reference}` }
            })
          };
        }
        return originalFetch(url, opts);
      };

      const initRes = await originalFetch(`${baseUrl}/paystack/initialize`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ planId: plan.id })
      });
      assert.equal(initRes.status, 200);
      const initJson = await initRes.json();

      assert.equal(initJson.amountNGN, expectedAmounts[plan.id]);
      assert.equal(proofJson.proof.amount, expectedAmounts[plan.id]);
      assert.equal(initJson.amountNGN, proofJson.proof.amount);
      assert.equal(initJson.amountNGN, plan.priceNGN);
      assert.equal(initializedAmountKobo, proofJson.proof.amount * 100);
      assert.deepEqual(initializedChannels, ['card']);
    }
  });
});

test('SAFE FAIL: unset PAYSTACK_SECRET_KEY returns 503 not configured without affecting bank proof or JSON parsing', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    delete process.env.PAYSTACK_SECRET_KEY;
    const user = { id: 'u7', email: 'u7@example.com', username: 'u7', isPro: false };
    db.data.users.push(user);
    const token = makeToken(user);

    const initRes = await fetch(`${baseUrl}/paystack/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ planId: 'pro_monthly' })
    });
    assert.equal(initRes.status, 503);
    assert.match((await initRes.json()).error, /not configured/i);

    const verifyRes = await fetch(`${baseUrl}/paystack/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ reference: 'ref_missing_key' })
    });
    assert.equal(verifyRes.status, 503);
    assert.match((await verifyRes.json()).error, /not configured/i);

    const webhookRes = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': 'anything' },
      body: JSON.stringify({ event: 'charge.success', data: { reference: 'ref_missing_key' } })
    });
    assert.equal(webhookRes.status, 503);
    assert.match((await webhookRes.json()).error, /not configured/i);

    // Pro not granted, and existing routes (/plans, /submit-proof) still parse JSON and work normally
    assert.equal(db.findOne('users', u => u.id === user.id).isPro, false);

    const plansRes = await fetch(`${baseUrl}/plans`);
    assert.equal(plansRes.status, 200);

    const proofRes = await fetch(`${baseUrl}/submit-proof`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        planId: 'pro_monthly',
        currency: 'NGN',
        senderName: 'Test User',
        senderBank: 'Fidelity Bank',
        transactionReference: 'BANK_SAFE_FAIL_1234'
      })
    });
    assert.equal(proofRes.status, 200);
    assert.equal((await proofRes.json()).status, 'pending_verification');
  });
});

test('NEW Paystack-Signature webhook: valid, wrong secret, stale timestamp, tampered body, rotation (two v1), no header, nothing configured', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    process.env.PAYSTACK_WEBHOOK_SECRET = TEST_WEBHOOK_SECRET;
    const nowSec = Math.floor(Date.now() / 1000);

    const makeEvent = (id, ref) => JSON.stringify({
      event: 'charge.success',
      data: {
        reference: ref,
        status: 'success',
        amount: 580000,
        currency: 'NGN',
        metadata: { userId: id, planId: 'pro_monthly' }
      }
    });

    // 1. Valid new signature
    const u1 = { id: 'nw1', email: 'nw1@example.com', username: 'nw1', isPro: false };
    db.data.users.push(u1);
    const body1 = makeEvent(u1.id, 'ref_new_ok');
    const rValid = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Paystack-Signature': signNewWebhook(body1, nowSec)
      },
      body: body1
    });
    assert.equal(rValid.status, 200);
    assert.equal(db.findOne('users', u => u.id === u1.id).isPro, true);

    // 2. Wrong secret
    const u2 = { id: 'nw2', email: 'nw2@example.com', username: 'nw2', isPro: false };
    db.data.users.push(u2);
    const body2 = makeEvent(u2.id, 'ref_new_wrong');
    const rWrong = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Paystack-Signature': signNewWebhook(body2, nowSec, 'whsec_wrong_secret')
      },
      body: body2
    });
    assert.equal(rWrong.status, 401);
    assert.equal(db.findOne('users', u => u.id === u2.id).isPro, false);

    // 3. Stale timestamp (> 300s old)
    const staleSec = nowSec - 305;
    const rStale = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Paystack-Signature': signNewWebhook(body2, staleSec)
      },
      body: body2
    });
    assert.equal(rStale.status, 401);
    assert.equal(db.findOne('users', u => u.id === u2.id).isPro, false);

    // 4. Tampered body
    const tamperedBody = body2.replace('580000', '100');
    const rTampered = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Paystack-Signature': signNewWebhook(body2, nowSec)
      },
      body: tamperedBody
    });
    assert.equal(rTampered.status, 401);
    assert.equal(db.findOne('users', u => u.id === u2.id).isPro, false);

    // 5. Two v1 entries during key rotation (first old/non-matching, second valid)
    const u3 = { id: 'nw3', email: 'nw3@example.com', username: 'nw3', isPro: false };
    db.data.users.push(u3);
    const body3 = makeEvent(u3.id, 'ref_new_rot');
    const badHex = crypto.createHmac('sha512', 'whsec_old_rotated').update(`${nowSec}.${body3}`).digest('hex');
    const goodHex = crypto.createHmac('sha512', TEST_WEBHOOK_SECRET).update(`${nowSec}.${body3}`).digest('hex');
    const rRot = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Paystack-Signature': `t=${nowSec},v1=old_id:${badHex},v1=new_id:${goodHex}`
      },
      body: body3
    });
    assert.equal(rRot.status, 200);
    assert.equal(db.findOne('users', u => u.id === u3.id).isPro, true);

    // 6. No signature header at all
    const rNone = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body2
    });
    assert.equal(rNone.status, 401);

    // 7. Nothing configured (neither PAYSTACK_WEBHOOK_SECRET nor PAYSTACK_SECRET_KEY)
    delete process.env.PAYSTACK_WEBHOOK_SECRET;
    delete process.env.PAYSTACK_SECRET_KEY;
    const rUnconf = await fetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: body2
    });
    assert.equal(rUnconf.status, 503);
    assert.match((await rUnconf.json()).error, /not configured/i);
  });
});

test('GET /api/subscriptions/plans returns updated Fidelity Bank PLC details', async () => {
  await withPaystackServer(async ({ baseUrl }) => {
    const res = await fetch(`${baseUrl}/plans`);
    assert.equal(res.status, 200);
    const json = await res.json();
    assert.equal(json.bankDetails.accountNumber, '6674010964');
    assert.equal(json.bankDetails.bankName, 'Fidelity Bank PLC');
    assert.equal(json.bankDetails.accountName, 'CHIEMERIA JOHN OKEKE');
  });
});

test('Region pricing: Nigeria (5800/8700/71100) vs International (8700/13000/107300) and server enforces exact saved amount', async () => {
  await withPaystackServer(async ({ baseUrl, originalFetch }) => {
    const ngUser = { id: 'ng-u1', email: 'ng@example.com', username: 'nguser', isPro: false };
    const usUser = { id: 'us-u1', email: 'us@example.com', username: 'ususer', isPro: false };
    db.data.users.push(ngUser, usUser);
    const ngToken = makeToken(ngUser);
    const usToken = makeToken(usUser);

    const expectedNG = { pro_monthly: 5800, pro_duo: 8700, pro_lifetime: 71100 };
    const expectedIntl = { pro_monthly: 8700, pro_duo: 13000, pro_lifetime: 107300 };

    // 1. /plans returns NG for NG header and for missing header (fail-safe)
    for (const headers of [{ 'cf-ipcountry': 'NG' }, {}]) {
      const r = await originalFetch(`${baseUrl}/plans?currency=NGN`, { headers });
      assert.equal(r.status, 200);
      const j = await r.json();
      assert.equal(j.isNigeria, true);
      assert.equal(j.pricingRegion, 'NG');
      assert.equal(j.countrySource, headers['cf-ipcountry'] ? 'cf-ipcountry' : 'default');
      for (const p of j.plans) {
        assert.equal(p.localPrice, expectedNG[p.id]);
        assert.equal(p.checkoutPriceNGN, expectedNG[p.id]);
      }
    }

    // 2. /plans returns INTL for US header
    const usPlansRes = await originalFetch(`${baseUrl}/plans?currency=NGN`, {
      headers: { 'cf-ipcountry': 'US' }
    });
    assert.equal(usPlansRes.status, 200);
    const usPlansJson = await usPlansRes.json();
    assert.equal(usPlansJson.isNigeria, false);
    assert.equal(usPlansJson.pricingRegion, 'INTL');
    assert.equal(usPlansJson.countrySource, 'cf-ipcountry');
    for (const p of usPlansJson.plans) {
      assert.equal(p.localPrice, expectedIntl[p.id]);
      assert.equal(p.checkoutPriceNGN, expectedIntl[p.id]);
    }

    // 2b. submit-proof (bank transfer) is blocked for non-Nigeria users (403)
    const usProofRes = await originalFetch(`${baseUrl}/submit-proof`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${usToken}`, 'cf-ipcountry': 'US' },
      body: JSON.stringify({
        planId: 'pro_monthly',
        currency: 'NGN',
        senderName: 'Foreign User',
        senderBank: 'Fidelity Bank',
        transactionReference: 'US_CHEAT_PROOF_1234'
      })
    });
    assert.equal(usProofRes.status, 403);

    // 3. /paystack/initialize uses fixed NG vs INTL prices strictly from server header
    let lastInitKobo = null;
    global.fetch = async (url, opts) => {
      if (String(url) === 'https://api.paystack.co/transaction/initialize') {
        const sent = JSON.parse(opts.body);
        lastInitKobo = sent.amount;
        return {
          ok: true,
          json: async () => ({ status: true, data: { authorization_url: `https://checkout.paystack.com/${sent.reference}` } })
        };
      }
      return originalFetch(url, opts);
    };

    for (const plan of SUBSCRIPTION_PLANS.filter(p => p.availableForPurchase !== false)) {
      const ngInit = await originalFetch(`${baseUrl}/paystack/initialize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ngToken}`, 'cf-ipcountry': 'NG' },
        body: JSON.stringify({ planId: plan.id, amount: 100, pricingRegion: 'NG' })
      });
      assert.equal(ngInit.status, 200);
      const ngJson = await ngInit.json();
      assert.equal(ngJson.amountNGN, expectedNG[plan.id]);
      assert.equal(lastInitKobo, expectedNG[plan.id] * 100);

      const usInit = await originalFetch(`${baseUrl}/paystack/initialize`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${usToken}`, 'cf-ipcountry': 'US' },
        body: JSON.stringify({ planId: plan.id, expectedAmountNGN: expectedIntl[plan.id], amount: 100, pricingRegion: 'NG' })
      });
      assert.equal(usInit.status, 200);
      const usJson = await usInit.json();
      assert.equal(usJson.amountNGN, expectedIntl[plan.id]);
      assert.equal(usJson.pricingRegion, 'INTL');
      assert.equal(lastInitKobo, expectedIntl[plan.id] * 100);
    }

    // 3b. Old app outside Nigeria (missing or mismatched expectedAmountNGN) is refused
    const usMissingExpected = await originalFetch(`${baseUrl}/paystack/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${usToken}`, 'cf-ipcountry': 'US' },
      body: JSON.stringify({ planId: 'pro_monthly' })
    });
    assert.equal(usMissingExpected.status, 409);
    assert.equal((await usMissingExpected.json()).error, 'Please update the app or use auraalarm.com');

    const usWrongExpected = await originalFetch(`${baseUrl}/paystack/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${usToken}`, 'cf-ipcountry': 'US' },
      body: JSON.stringify({ planId: 'pro_monthly', expectedAmountNGN: 5800 })
    });
    assert.equal(usWrongExpected.status, 409);
    assert.equal((await usWrongExpected.json()).error, 'Please update the app or use auraalarm.com');

    // 3c. New Aura Duo (pro_duo) purchases are blocked on both bank transfer and Paystack checkout
    const duoProofRes = await originalFetch(`${baseUrl}/submit-proof`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ngToken}`, 'cf-ipcountry': 'NG' },
      body: JSON.stringify({
        planId: 'pro_duo',
        currency: 'NGN',
        senderName: 'Test Sender',
        senderBank: 'Fidelity Bank',
        transactionReference: 'DUO_BLOCKED_1234'
      })
    });
    assert.equal(duoProofRes.status, 400);
    assert.match((await duoProofRes.json()).error, /unavailable/i);

    const duoInitRes = await originalFetch(`${baseUrl}/paystack/initialize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${ngToken}`, 'cf-ipcountry': 'NG' },
      body: JSON.stringify({ planId: 'pro_duo' })
    });
    assert.equal(duoInitRes.status, 400);
    assert.match((await duoInitRes.json()).error, /unavailable/i);

    // 4. Foreign user attempting to confirm with NG amount (5800) instead of INTL (8700) is rejected
    const intlTx = db.findOne('transactions', t => t.userId === usUser.id && t.planId === 'pro_monthly');
    const cheatBody = JSON.stringify({
      event: 'charge.success',
      data: {
        reference: intlTx.reference,
        status: 'success',
        amount: 580000,
        currency: 'NGN',
        metadata: { userId: usUser.id, planId: 'pro_monthly', pricingRegion: 'NG' }
      }
    });
    const cheatRes = await originalFetch(`${baseUrl}/paystack-webhook`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-paystack-signature': signWebhook(cheatBody) },
      body: cheatBody
    });
    assert.equal(cheatRes.status, 200);
    assert.equal((await cheatRes.json()).ignored, true);
    assert.equal(db.findOne('users', u => u.id === usUser.id).isPro, false);
  });
});
