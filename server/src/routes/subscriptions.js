import express from 'express';
import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import fs from 'fs';
import { db, UPLOADS_DIR } from '../db.js';
import { adminMiddleware, authMiddleware, isSubscriptionActive, isFreeTrialActive } from '../middleware/auth.js';
import { syncReferralRewards } from '../services/referrals.js';
import { sendPaymentConfirmationEmail } from '../services/mailer.js';

const router = express.Router();

export const MAX_RECEIPT_BYTES = 3 * 1024 * 1024; // 3 MB
export const MAX_RECEIPTS_PER_USER = 20;

export function detectReceiptMimeType(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return { mime: null, ext: null, isHeic: false };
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
  // PDF: %PDF-
  if (
    buffer[0] === 0x25 && buffer[1] === 0x50 && buffer[2] === 0x44 && buffer[3] === 0x46 && buffer[4] === 0x2d
  ) {
    return { mime: 'application/pdf', ext: '.pdf', isHeic: false };
  }
  // HEIC / HEIF
  if (buffer.slice(4, 8).toString('ascii') === 'ftyp') {
    const brand = buffer.slice(8, 12).toString('ascii').toLowerCase();
    if (['heic', 'heix', 'hevc', 'hevx', 'mif1', 'msf1'].includes(brand)) {
      return { mime: null, ext: null, isHeic: true };
    }
  }
  return { mime: null, ext: null, isHeic: false };
}

const uploadReceipt = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_RECEIPT_BYTES }
});

// Worldwide Supported Currencies & Exchange Rates (relative to USD)
export const SUPPORTED_CURRENCIES = {
  USD: { symbol: '$', name: 'US Dollar', rate: 1.0, flag: '🇺🇸' },
  EUR: { symbol: '€', name: 'Euro (EU)', rate: 0.92, flag: '🇪🇺' },
  GBP: { symbol: '£', name: 'British Pound', rate: 0.79, flag: '🇬🇧' },
  NGN: { symbol: '₦', name: 'Nigerian Naira', rate: 1450, flag: '🇳🇬' },
  CAD: { symbol: 'CA$', name: 'Canadian Dollar', rate: 1.37, flag: '🇨🇦' },
  AUD: { symbol: 'AU$', name: 'Australian Dollar', rate: 1.52, flag: '🇦🇺' },
  INR: { symbol: '₹', name: 'Indian Rupee', rate: 84.5, flag: '🇮🇳' },
  ZAR: { symbol: 'R', name: 'South African Rand', rate: 18.2, flag: '🇿🇦' },
  KES: { symbol: 'KSh', name: 'Kenyan Shilling', rate: 130, flag: '🇰🇪' },
  GHS: { symbol: 'GH₵', name: 'Ghanaian Cedi', rate: 15.5, flag: '🇬🇭' },
  AED: { symbol: 'AED', name: 'UAE Dirham', rate: 3.67, flag: '🇦🇪' },
  JPY: { symbol: '¥', name: 'Japanese Yen', rate: 154, flag: '🇯🇵' }
};

// Base Plans with fixed USD display estimates and fixed NGN amounts (Nigeria vs International)
export const SUBSCRIPTION_PLANS = [
  {
    id: 'pro_monthly',
    name: 'Aura Pro Monthly',
    tagline: 'Personal Circadian & Sleep Master',
    baseUSD: 5.99,
    priceUSD: 5.99,
    priceNGN: 5800,
    priceNGNIntl: 8700,
    interval: 'month',
    badge: 'PRO',
    highlight: false,
    features: [
      'Unlimited Loved-One Custom Alarm Screens',
      'Exclusive VIP 528Hz Solfeggio & Astral Sleep Sounds',
      'Saved Location Reminders (Manual Proximity Check)',
      'Circadian Mobility & HIIT Text Routines',
      'Personal Alarm Notes'
    ]
  },
  {
    id: 'pro_duo',
    name: 'Aura Duo Couples Pass',
    tagline: 'Currently unavailable for new purchases',
    availableForPurchase: false,
    baseUSD: 8.99,
    priceUSD: 8.99,
    priceNGN: 8700,
    priceNGNIntl: 13000,
    interval: 'month',
    badge: 'DUO VIP',
    highlight: false,
    features: [
      'Everything in Aura Pro for your account',
      'In-app check-in history (no SMS or WhatsApp alerts)',
      'VIP Priority Support directly with Developer'
    ]
  },
  {
    id: 'pro_lifetime',
    name: 'Founder Lifetime VIP Pass',
    tagline: 'Pay Once, Own AuraAlarm Forever',
    baseUSD: 73.99,
    priceUSD: 73.99,
    priceNGN: 71100,
    priceNGNIntl: 107300,
    interval: 'lifetime',
    badge: 'FOUNDER VIP',
    highlight: false,
    features: [
      'One-Time Payment — Zero Recurring Fees Forever',
      'All Future Soundscapes, Updates & Features Included',
      'Exclusive Golden Founder Badge on Dashboard',
      'Direct Support with Creator (okeke12347@gmail.com)',
      '7-Day Refund Review (see Terms)'
    ]
  }
];

// Detect visitor country strictly on the server from Cloudflare/proxy header.
// Fails safe to 'NG' when the header is missing or unknown (XX / T1) so Nigerian users
// are never accidentally overcharged or blocked from Fidelity Bank transfer.
function isValidCountryCode(code) {
  return /^[A-Z]{2}$/.test(code) && code !== 'XX' && code !== 'T1';
}

function getTrustedProxyCountry(req) {
  const configuredSecret = String(process.env.PROXY_COUNTRY_SECRET || '').trim();
  const providedSecret = String(req?.headers?.['x-proxy-secret'] || '').trim();
  if (!configuredSecret || !providedSecret) return '';

  const a = Buffer.from(configuredSecret, 'utf8');
  const b = Buffer.from(providedSecret, 'utf8');
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
    return '';
  }

  const proxyCountry = String(req?.headers?.['x-proxy-country'] || '').trim().toUpperCase();
  return isValidCountryCode(proxyCountry) ? proxyCountry : '';
}

export function hasCfCountryHeader(req) {
  if (getTrustedProxyCountry(req)) return true;
  const raw = String(req?.headers?.['cf-ipcountry'] || '').trim().toUpperCase();
  return isValidCountryCode(raw);
}

export function detectRequestCountry(req) {
  const trustedProxyCountry = getTrustedProxyCountry(req);
  if (trustedProxyCountry) {
    return trustedProxyCountry;
  }
  const raw = String(req?.headers?.['cf-ipcountry'] || '').trim().toUpperCase();
  if (isValidCountryCode(raw)) {
    return raw;
  }
  return 'NG';
}

export function isNigeriaRegion(countryCode) {
  return String(countryCode || 'NG').trim().toUpperCase() === 'NG';
}

export function getPlanNgnPrice(plan, isNigeria = true) {
  return isNigeria ? plan.priceNGN : plan.priceNGNIntl;
}

// Helper to calculate price in any currency (non-NGN display conversions)
export function getPriceInCurrency(baseUSD, currency) {
  const curr = SUPPORTED_CURRENCIES[currency] || SUPPORTED_CURRENCIES.USD;
  const raw = baseUSD * curr.rate;
  if (currency === 'NGN') return Math.round(raw / 100) * 100;
  if (currency === 'INR' || currency === 'JPY' || currency === 'KES') return Math.round(raw);
  return Math.round(raw * 100) / 100;
}

export const BANK_DETAILS = {
  bankName: 'Fidelity Bank PLC',
  accountName: 'CHIEMERIA JOHN OKEKE',
  accountNumber: '6674010964',
  supportEmail: 'okeke12347@gmail.com'
};

// GET /api/subscriptions/plans
router.get('/plans', (req, res) => {
  const currency = req.query.currency || 'USD';
  const country = detectRequestCountry(req);
  const countrySource = getTrustedProxyCountry(req)
    ? 'cf-proxy'
    : (hasCfCountryHeader(req) ? 'cf-ipcountry' : 'default');
  const isNigeria = isNigeriaRegion(country);
  const pricingRegion = isNigeria ? 'NG' : 'INTL';

  const plansWithCurrency = SUBSCRIPTION_PLANS.map(p => ({
    ...p,
    checkoutPriceNGN: getPlanNgnPrice(p, isNigeria),
    currency,
    localPrice: currency === 'NGN' ? getPlanNgnPrice(p, isNigeria) : getPriceInCurrency(p.baseUSD, currency),
    symbol: SUPPORTED_CURRENCIES[currency]?.symbol || '$'
  }));

  res.json({
    success: true,
    country,
    countrySource,
    isNigeria,
    pricingRegion,
    plans: plansWithCurrency,
    supportedCurrencies: SUPPORTED_CURRENCIES,
    activeCurrency: currency,
    bankDetails: BANK_DETAILS
  });
});

// GET /api/subscriptions/my-status
router.get('/my-status', authMiddleware, (req, res) => {
  try {
    const user = db.findOne('users', u => u.id === req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const transactions = db.find('transactions', t => t.userId === req.user.id) || [];
    const payments = db.find('payments', p => p.userId === req.user.id) || [];
    const pendingProof = transactions.find(t => t.status === 'pending_verification');

    const trialActive = isFreeTrialActive(user);
    const trialEndsAt = user.trialEndsAt || null;
    const trialDaysLeft = trialActive && trialEndsAt
      ? Math.max(0, Math.ceil((Date.parse(trialEndsAt) - Date.now()) / 86_400_000))
      : 0;

    res.json({
      success: true,
      isPro: isSubscriptionActive(user),
      proPlan: user.proPlan || 'free',
      proPlanName: user.proPlanName || 'Free Tier',
      proBadge: user.proBadge || (isSubscriptionActive(user) ? 'VIP' : 'FREE'),
      proSubscribedAt: user.proSubscribedAt || null,
      proExpiresAt: user.proExpiresAt || null,
      subscriptionStatus: isSubscriptionActive(user)
        ? (trialActive && !user.isPro ? 'trial' : 'active')
        : user.proExpiresAt && Date.parse(user.proExpiresAt) <= Date.now()
          ? 'expired'
          : user.subscriptionStatus || 'none',
      isFreeTrialActive: trialActive,
      trialStartedAt: user.trialStartedAt || null,
      trialEndsAt,
      trialDaysLeft,
      pendingProof: pendingProof || null,
      transactions,
      payments
    });
  } catch (err) {
    console.error('Fetch subscription status error:', err);
    res.status(500).json({ error: 'Failed to retrieve subscription status' });
  }
});

// POST /api/subscriptions/upload-receipt
// Upload receipt screenshot / PDF proof (stored durably in DB, admin-only access, max 3 MB)
router.post('/upload-receipt', authMiddleware, (req, res) => {
  uploadReceipt.single('receipt')(req, res, async (uploadErr) => {
    try {
      if (uploadErr) {
        if (uploadErr.code === 'LIMIT_FILE_SIZE') {
          return res.status(400).json({ error: 'Receipt file is too large. Please upload a JPG, PNG, WebP, or PDF file under 3 MB.' });
        }
        return res.status(400).json({ error: uploadErr.message || 'Invalid receipt upload.' });
      }
      if (!req.file || !req.file.buffer) {
        return res.status(400).json({ error: 'Please select a receipt image or PDF to upload.' });
      }
      if (req.file.buffer.length > MAX_RECEIPT_BYTES) {
        return res.status(400).json({ error: 'Receipt file is too large. Please upload a JPG, PNG, WebP, or PDF file under 3 MB.' });
      }

      const detected = detectReceiptMimeType(req.file.buffer);
      if (detected.isHeic) {
        return res.status(400).json({ error: 'HEIC images are not supported. Please upload a JPG, PNG, WebP screenshot, or PDF receipt.' });
      }
      if (!detected.mime) {
        return res.status(400).json({ error: 'Unsupported file type. Please upload a JPG, PNG, WebP image, or PDF receipt.' });
      }

      const existingCount = await db.countUserReceipts(req.user.id);
      if (existingCount >= MAX_RECEIPTS_PER_USER) {
        return res.status(400).json({
          error: `Receipt limit reached (max ${MAX_RECEIPTS_PER_USER} receipts per account). Please contact support if you need help verifying a transfer.`
        });
      }

      const filename = `proof-${uuidv4()}${detected.ext}`;
      await db.saveReceipt({
        filename,
        userId: req.user.id,
        mimeType: detected.mime,
        buffer: req.file.buffer
      });

      const receiptUrl = `/uploads/receipts/${filename}`;
      return res.json({
        success: true,
        receiptUrl,
        filename,
        message: 'Payment receipt uploaded successfully'
      });
    } catch (err) {
      console.error('Upload receipt error:', err);
      return res.status(500).json({ error: err.message || 'Failed to upload receipt' });
    }
  });
});

// POST /api/subscriptions/submit-proof
// SUBMIT PROOF OF PAYMENT (DOES NOT GRANT PRO WITHOUT VERIFICATION)
router.post('/submit-proof', authMiddleware, async (req, res) => {
  try {
    const { 
      planId, 
      currency = 'NGN', 
      senderName, 
      senderBank, 
      transactionReference, 
      receiptUrl, 
      notes = '' 
    } = req.body;

    const plan = SUBSCRIPTION_PLANS.find(p => p.id === planId);
    if (!plan) {
      return res.status(400).json({ error: 'Invalid subscription plan' });
    }
    if (plan.availableForPurchase === false) {
      return res.status(400).json({
        error: 'Aura Duo is temporarily unavailable for new purchases. Please choose VIP Monthly or Founder Lifetime VIP.'
      });
    }

    if (!senderName || senderName.trim().length < 3) {
      return res.status(400).json({ error: 'Please enter the Sender Account Name shown on your transfer' });
    }

    if (!senderBank || senderBank.trim().length < 2) {
      return res.status(400).json({ error: 'Please enter the Bank used to make the transfer' });
    }

    if (!transactionReference || transactionReference.trim().length < 4) {
      return res.status(400).json({ error: 'Please enter the Bank Transaction Reference / Session ID from your receipt' });
    }

    const user = db.findOne('users', u => u.id === req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const country = detectRequestCountry(req);
    if (!isNigeriaRegion(country)) {
      return res.status(403).json({
        error: 'Bank transfer is available for Nigerian bank accounts only. Please use Pay by Card.'
      });
    }

    const amount = currency === 'NGN' ? plan.priceNGN : getPriceInCurrency(plan.baseUSD, currency);
    const proofId = uuidv4();
    const now = new Date().toISOString();

    const proofRecord = {
      id: proofId,
      userId: user.id,
      userName: user.name || user.username,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      amount,
      currency,
      paymentMethod: 'fidelity_bank_transfer',
      settlementAccount: `${BANK_DETAILS.bankName} (${BANK_DETAILS.accountName})`,
      senderName: senderName.trim(),
      senderBank: senderBank.trim(),
      transactionReference: transactionReference.trim(),
      receiptUrl: receiptUrl || null,
      notes: notes.trim(),
      status: 'pending_verification', // STRICTLY PENDING! NO FREE ACCESS!
      createdAt: now
    };

    const paymentRecord = {
      id: proofId,
      userId: user.id,
      userName: user.name || user.username,
      userEmail: user.email,
      plan: plan.name,
      planId: plan.id,
      amount,
      currency,
      dateSubmitted: now,
      proofReference: transactionReference.trim(),
      receiptUrl: receiptUrl || null,
      senderName: senderName.trim(),
      senderBank: senderBank.trim(),
      status: 'pending',
      confirmedBy: null,
      dateConfirmed: null,
      rejectionReason: null,
      notes: notes.trim(),
      createdAt: now
    };

    // Save proof to payments and transactions
    await db.insert('payments', paymentRecord);
    await db.insert('transactions', proofRecord);

    if (db.pool) {
      try {
        await db.pool.query(
          `INSERT INTO payments (id, user_id, plan, amount, currency, date_submitted, proof_reference, receipt_url, sender_name, sender_bank, status, notes, created_at)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)
           ON CONFLICT (id) DO NOTHING`,
          [
            paymentRecord.id,
            paymentRecord.userId,
            paymentRecord.plan,
            paymentRecord.amount,
            paymentRecord.currency,
            paymentRecord.dateSubmitted,
            paymentRecord.proofReference,
            paymentRecord.receiptUrl,
            paymentRecord.senderName,
            paymentRecord.senderBank,
            'pending',
            paymentRecord.notes,
            paymentRecord.createdAt
          ]
        );
      } catch (pgErr) {
        console.error('Postgres payments insert error:', pgErr);
      }
    }

    // Update user record with pending verification status (isPro REMAINS FALSE)
    const alreadyActive = isSubscriptionActive(user);
    const updatedUser = await db.update('users', u => u.id === req.user.id, {
      isPro: alreadyActive,
      subscriptionStatus: alreadyActive ? 'active' : 'pending_verification',
      pendingPlan: plan.name,
      pendingReference: transactionReference.trim(),
      pendingSubmittedAt: now
    });

    const { passwordHash: _, ...safeUser } = updatedUser;

    res.json({
      success: true,
      status: 'pending_verification',
      proof: proofRecord,
      payment: paymentRecord,
      user: safeUser,
      message: 'Payment proof received. We will confirm within 24 hours.'
    });
  } catch (err) {
    console.error('Submit payment proof error:', err);
    res.status(500).json({ error: err.message || 'Failed to submit payment proof' });
  }
});

// Legacy inline card endpoint disabled in favor of Paystack hosted checkout + webhook
router.post('/process-card', authMiddleware, (req, res) => {
  return res.status(410).json({
    error: 'Legacy card checkout is disabled. Please use Paystack hosted checkout.'
  });
});

// Separate helper for card payments that sets the exact same user fields as /admin/approve
export async function grantCardProSubscription({ user, plan, now = new Date() }) {
  let expiresAt = null;
  if (plan.interval === 'month') {
    const exp = new Date(now);
    exp.setDate(exp.getDate() + 30);
    expiresAt = exp.toISOString();
  } else if (plan.interval === 'year') {
    const exp = new Date(now);
    exp.setDate(exp.getDate() + 365);
    expiresAt = exp.toISOString();
  }

  const updatedUser = await db.update('users', u => u.id === user.id, {
    isPro: true,
    proPlan: plan.id,
    proPlanName: plan.name,
    proBadge: plan.badge,
    proSubscribedAt: now.toISOString(),
    firstProSubscribedAt: user.firstProSubscribedAt || user.proSubscribedAt || now.toISOString(),
    proExpiresAt: expiresAt,
    subscriptionStatus: 'active',
    pendingPlan: null,
    pendingReference: null
  });

  if (updatedUser?.referredBy) {
    await syncReferralRewards(updatedUser.referredBy);
  }

  return { updatedUser, expiresAt };
}

const paystackReferenceLocks = new Map();
async function withPaystackReferenceLock(reference, fn) {
  const prev = paystackReferenceLocks.get(reference) || Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  paystackReferenceLocks.set(reference, next);
  try {
    return await next;
  } finally {
    if (paystackReferenceLocks.get(reference) === next) {
      paystackReferenceLocks.delete(reference);
    }
  }
}

async function finalizePaystackPayment({ reference, payment, expectedUserId = null }) {
  const existingTx = db.findOne('transactions', t => t.reference === reference);
  if (existingTx && existingTx.status === 'approved') {
    if (expectedUserId && existingTx.userId !== expectedUserId) {
      return { status: 403, error: 'This payment reference belongs to another account' };
    }
    const existingUser = db.findOne('users', u => u.id === existingTx.userId);
    return {
      status: 200,
      alreadyProcessed: true,
      user: existingUser,
      transaction: existingTx
    };
  }

  const userId = existingTx?.userId || payment?.metadata?.userId;
  const planId = existingTx?.planId || payment?.metadata?.planId;

  if (!userId || !planId) {
    return { status: 400, error: 'Missing user or plan metadata for this Paystack reference' };
  }
  if (expectedUserId && String(userId) !== String(expectedUserId)) {
    return { status: 403, error: 'This payment reference belongs to another account' };
  }
  if (payment?.metadata?.userId && String(payment.metadata.userId) !== String(userId)) {
    return { status: 400, error: 'Payment metadata user mismatch' };
  }

  const plan = SUBSCRIPTION_PLANS.find(p => p.id === planId);
  if (!plan) {
    return { status: 400, error: 'Invalid subscription plan' };
  }

  const user = db.findOne('users', u => u.id === userId);
  if (!user) {
    return { status: 404, error: 'User not found' };
  }

  const isIntlFromTxOrMeta = existingTx?.pricingRegion
    ? existingTx.pricingRegion === 'INTL'
    : payment?.metadata?.pricingRegion === 'INTL';
  const expectedAmountNGN = existingTx?.amount
    ? Number(existingTx.amount)
    : getPlanNgnPrice(plan, !isIntlFromTxOrMeta);
  const expectedKobo = existingTx?.amountKobo
    ? Number(existingTx.amountKobo)
    : Math.round(expectedAmountNGN * 100);
  if (
    payment?.status !== 'success' ||
    payment?.reference !== reference ||
    payment?.currency !== 'NGN' ||
    Number(payment?.amount) !== expectedKobo
  ) {
    return {
      status: 400,
      error: 'Paystack payment verification failed (status, amount, or currency mismatch)'
    };
  }

  const now = new Date();
  const nowIso = now.toISOString();

  let transaction;
  if (existingTx) {
    transaction = await db.update('transactions', t => t.id === existingTx.id, {
      status: 'approved',
      verifiedAt: nowIso
    });
  } else {
    transaction = await db.insert('transactions', {
      id: uuidv4(),
      reference,
      userId: user.id,
      userName: user.name || user.username,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      amount: expectedAmountNGN,
      currency: 'NGN',
      paymentMethod: 'paystack_hosted_checkout',
      status: 'approved',
      verifiedAt: nowIso,
      createdAt: nowIso
    });
  }

  const { updatedUser } = await grantCardProSubscription({ user, plan, now });

  return {
    status: 200,
    alreadyProcessed: false,
    user: updatedUser,
    plan,
    transaction
  };
}

// POST /api/subscriptions/paystack/initialize
// Server initializes Paystack hosted checkout using server-side NGN plan price
router.post('/paystack/initialize', authMiddleware, async (req, res) => {
  try {
    const { planId } = req.body;
    const plan = SUBSCRIPTION_PLANS.find(p => p.id === planId);
    if (!plan) {
      return res.status(400).json({ error: 'Invalid subscription plan' });
    }
    if (plan.availableForPurchase === false) {
      return res.status(400).json({
        error: 'Aura Duo is temporarily unavailable for new purchases. Please choose VIP Monthly or Founder Lifetime VIP.'
      });
    }

    const user = db.findOne('users', u => u.id === req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecret) {
      return res.status(503).json({ error: 'Card payments are not configured. Please use bank transfer instead.' });
    }

    const country = detectRequestCountry(req);
    const isNigeria = isNigeriaRegion(country);
    const pricingRegion = isNigeria ? 'NG' : 'INTL';
    const reference = `aura_${uuidv4().replace(/-/g, '')}`;
    const amountNGN = getPlanNgnPrice(plan, isNigeria);
    const amountKobo = Math.round(amountNGN * 100);
    const nowIso = new Date().toISOString();

    // Prevent old apps outside Nigeria from displaying NG prices while charging INTL prices
    if (!isNigeria) {
      const clientExpected = req.body?.expectedAmountNGN;
      if (clientExpected === undefined || clientExpected === null || Number(clientExpected) !== amountNGN) {
        return res.status(409).json({
          error: 'Please update the app or use auraalarm.com'
        });
      }
    }

    await db.insert('transactions', {
      id: uuidv4(),
      reference,
      userId: user.id,
      userName: user.name || user.username,
      userEmail: user.email,
      planId: plan.id,
      planName: plan.name,
      amount: amountNGN,
      amountKobo,
      currency: 'NGN',
      country,
      pricingRegion,
      paymentMethod: 'paystack_hosted_checkout',
      status: 'pending_gateway',
      createdAt: nowIso
    });

    const initResponse = await fetch('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${paystackSecret}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        email: user.email,
        amount: amountKobo,
        currency: 'NGN',
        channels: ['card'],
        reference,
        callback_url: 'https://auraalarm.com/?payment=paystack',
        metadata: {
          userId: user.id,
          planId: plan.id,
          pricingRegion,
          country
        }
      })
    });

    const initData = await initResponse.json();
    if (!initResponse.ok || !initData?.status || !initData?.data?.authorization_url) {
      return res.status(502).json({ error: initData?.message || 'Could not start Paystack checkout' });
    }

    return res.json({
      success: true,
      authorizationUrl: initData.data.authorization_url,
      reference,
      planId: plan.id,
      amountNGN,
      pricingRegion,
      country,
      currency: 'NGN'
    });
  } catch (err) {
    console.error('Paystack initialize error:', err);
    return res.status(500).json({ error: 'Failed to start card checkout' });
  }
});

// POST /api/subscriptions/paystack/verify
// Verify Paystack payment reference on the server and grant Pro idempotently
router.post('/paystack/verify', authMiddleware, async (req, res) => {
  try {
    const { reference } = req.body;
    if (!reference || typeof reference !== 'string') {
      return res.status(400).json({ error: 'Payment reference is required' });
    }

    const existingTx = db.findOne('transactions', t => t.reference === reference);
    if (existingTx && String(existingTx.userId) !== String(req.user.id)) {
      return res.status(403).json({ error: 'This payment reference belongs to another account' });
    }

    if (existingTx && existingTx.status === 'approved') {
      const currentUser = db.findOne('users', u => u.id === req.user.id);
      const { passwordHash: _, ...safeUser } = currentUser || {};
      return res.json({
        success: true,
        alreadyProcessed: true,
        user: safeUser,
        message: 'Payment already verified.'
      });
    }

    const paystackSecret = process.env.PAYSTACK_SECRET_KEY;
    if (!paystackSecret) {
      return res.status(503).json({ error: 'Card payments are not configured.' });
    }

    const verifyRes = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      { headers: { Authorization: `Bearer ${paystackSecret}` } }
    );
    const verification = await verifyRes.json();
    if (!verifyRes.ok || !verification?.status || !verification?.data) {
      return res.status(400).json({ error: verification?.message || 'Could not verify payment with Paystack' });
    }

    const result = await withPaystackReferenceLock(reference, () =>
      finalizePaystackPayment({
        reference,
        payment: verification.data,
        expectedUserId: req.user.id
      })
    );

    if (result.status !== 200) {
      return res.status(result.status).json({ error: result.error });
    }

    const { passwordHash: _, ...safeUser } = result.user || {};
    return res.json({
      success: true,
      alreadyProcessed: result.alreadyProcessed,
      user: safeUser,
      plan: result.plan,
      message: 'Payment verified through Paystack.'
    });
  } catch (err) {
    console.error('Paystack verify error:', err);
    return res.status(500).json({ error: 'Payment verification failed' });
  }
});

function constantTimeHexMatch(aHex, bHex) {
  const aBuf = Buffer.from(String(aHex || '').toLowerCase(), 'utf8');
  const bBuf = Buffer.from(String(bHex || '').toLowerCase(), 'utf8');
  return aBuf.length > 0 && aBuf.length === bBuf.length && crypto.timingSafeEqual(aBuf, bBuf);
}

function verifyPaystackWebhookRequest(req) {
  const webhookSecret = process.env.PAYSTACK_WEBHOOK_SECRET;
  const legacySecret = process.env.PAYSTACK_SECRET_KEY;
  const newHeader = req.headers['paystack-signature'];
  const oldHeader = req.headers['x-paystack-signature'];
  const rawBody = req.rawBody;

  if (!webhookSecret && !legacySecret) {
    return { status: 503, error: 'Card payments are not configured.' };
  }

  // NEW format: Paystack-Signature: t=<unix seconds>,v1=<key id>:<hex>[,v1=<key id>:<hex>]
  if (newHeader) {
    if (!webhookSecret) {
      return { status: 503, error: 'Paystack webhook signing secret is not configured.' };
    }
    if (!rawBody) {
      return { status: 401, error: 'Missing webhook payload' };
    }

    const parts = String(newHeader).split(',').map(p => p.trim()).filter(Boolean);
    let timestampStr = null;
    const v1Hexes = [];

    for (const part of parts) {
      if (part.startsWith('t=')) {
        if (timestampStr === null) timestampStr = part.slice(2).trim();
      } else if (part.startsWith('v1=')) {
        const val = part.slice(3).trim();
        const colonIdx = val.indexOf(':');
        const hex = colonIdx !== -1 ? val.slice(colonIdx + 1).trim() : val;
        if (hex) v1Hexes.push(hex);
      }
    }

    if (!timestampStr || !/^\d+$/.test(timestampStr) || v1Hexes.length === 0) {
      return { status: 401, error: 'Invalid Paystack-Signature header' };
    }

    const nowSec = Math.floor(Date.now() / 1000);
    const tSec = Number(timestampStr);
    if (!Number.isFinite(tSec) || Math.abs(nowSec - tSec) > 300) {
      return { status: 401, error: 'Stale webhook timestamp' };
    }

    const signedPayload = Buffer.concat([Buffer.from(`${timestampStr}.`, 'utf8'), rawBody]);
    const expectedHex = crypto
      .createHmac('sha512', webhookSecret)
      .update(signedPayload)
      .digest('hex');

    const matched = v1Hexes.some(hex => constantTimeHexMatch(hex, expectedHex));
    if (!matched) {
      return { status: 401, error: 'Invalid webhook signature' };
    }
    return { status: 200 };
  }

  // OLD fallback: x-paystack-signature verified with PAYSTACK_SECRET_KEY
  if (!legacySecret) {
    return { status: 503, error: 'Card payments are not configured.' };
  }
  if (!oldHeader || !rawBody) {
    return { status: 401, error: 'Missing webhook signature' };
  }

  const expectedLegacy = crypto
    .createHmac('sha512', legacySecret)
    .update(rawBody)
    .digest('hex');

  if (!constantTimeHexMatch(oldHeader, expectedLegacy)) {
    return { status: 401, error: 'Invalid webhook signature' };
  }

  return { status: 200 };
}

// POST /api/subscriptions/paystack-webhook
// Handle Paystack webhook events with HMAC SHA512 signature verification (new Paystack-Signature & legacy x-paystack-signature)
router.post('/paystack-webhook', async (req, res) => {
  try {
    const verification = verifyPaystackWebhookRequest(req);
    if (verification.status !== 200) {
      return res.status(verification.status).json({ error: verification.error });
    }

    const event = req.body;
    if (event?.event !== 'charge.success' || !event?.data?.reference) {
      return res.status(200).json({ received: true, ignored: true });
    }

    const reference = event.data.reference;
    const result = await withPaystackReferenceLock(reference, () =>
      finalizePaystackPayment({ reference, payment: event.data })
    );

    if (result.status !== 200) {
      return res.status(200).json({ received: true, ignored: true, reason: result.error });
    }

    return res.status(200).json({
      received: true,
      alreadyProcessed: result.alreadyProcessed
    });
  } catch (err) {
    console.error('Paystack webhook error:', err);
    return res.status(500).json({ error: 'Webhook processing failed' });
  }
});

// --- ADMIN / OWNER VERIFICATION PANEL (OKEKE CHIEMERIA JOHN) ---

// GET /api/subscriptions/admin/proofs
// List all submitted proofs for John to review
router.get('/admin/proofs', adminMiddleware, (req, res) => {
  try {
    const transactions = db.find('transactions', () => true) || [];
    // Sort pending first, then by date desc
    const sorted = [...transactions].sort((a, b) => {
      if (a.status === 'pending_verification' && b.status !== 'pending_verification') return -1;
      if (b.status === 'pending_verification' && a.status !== 'pending_verification') return 1;
      return new Date(b.createdAt) - new Date(a.createdAt);
    });

    res.json({
      success: true,
      proofs: sorted,
      pendingCount: sorted.filter(t => t.status === 'pending_verification').length,
      approvedCount: sorted.filter(t => t.status === 'approved' || t.status === 'success').length
    });
  } catch (err) {
    console.error('Admin fetch proofs error:', err);
    res.status(500).json({ error: 'Failed to retrieve payment proofs' });
  }
});

// POST /api/subscriptions/admin/approve
// John verifies money in Fidelity Bank -> Click Approve -> User gets VIP Pro!
router.post('/admin/approve', adminMiddleware, async (req, res) => {
  try {
    const { proofId } = req.body;
    if (!proofId) {
      return res.status(400).json({ error: 'Transaction / Proof ID is required' });
    }

    const proof = db.findOne('transactions', t => t.id === proofId || t.reference === proofId);
    if (!proof) {
      return res.status(404).json({ error: 'Payment proof not found' });
    }
    if (proof.status !== 'pending_verification') {
      return res.status(409).json({ error: 'Only pending payment proofs can be approved' });
    }

    const targetUser = db.findOne('users', u => u.id === proof.userId);
    if (!targetUser) {
      return res.status(404).json({ error: 'Associated user not found' });
    }

    const plan = SUBSCRIPTION_PLANS.find(p => p.id === proof.planId) || SUBSCRIPTION_PLANS[0];
    const now = new Date();
    let expiresAt = null;
    if (plan.interval === 'month') {
      const exp = new Date(now);
      exp.setDate(exp.getDate() + 30);
      expiresAt = exp.toISOString();
    } else if (plan.interval === 'year') {
      const exp = new Date(now);
      exp.setDate(exp.getDate() + 365);
      expiresAt = exp.toISOString();
    }

    // 1. Upgrade user to PRO VIP
    const updatedUser = await db.update('users', u => u.id === targetUser.id, {
      isPro: true,
      proPlan: plan.id,
      proPlanName: plan.name,
      proBadge: plan.badge,
      proSubscribedAt: now.toISOString(),
      firstProSubscribedAt: targetUser.firstProSubscribedAt || targetUser.proSubscribedAt || now.toISOString(),
      proExpiresAt: expiresAt,
      subscriptionStatus: 'active',
      pendingPlan: null,
      pendingReference: null
    });

    const confirmedBy = 'Okeke Chiemeria John (Admin)';
    const dateConfirmed = now.toISOString();

    // 2. Mark transaction and payment as approved / confirmed
    await db.update('transactions', t => t.id === proof.id, {
      status: 'approved',
      approvedBy: confirmedBy,
      verifiedAt: dateConfirmed
    });

    await db.update('payments', p => p.id === proof.id || p.proofReference === proof.transactionReference, {
      status: 'confirmed',
      confirmedBy,
      dateConfirmed
    });

    if (db.pool) {
      try {
        await db.pool.query(
          `UPDATE payments SET status = 'confirmed', confirmed_by = $1, date_confirmed = $2 WHERE id = $3`,
          [confirmedBy, dateConfirmed, proof.id]
        );
      } catch (pgErr) {
        console.error('Postgres payments confirm update error:', pgErr);
      }
    }

    if (updatedUser.referredBy) await syncReferralRewards(updatedUser.referredBy);

    // Send confirmation email if SMTP is configured
    let emailResult = { sent: false };
    try {
      emailResult = await sendPaymentConfirmationEmail({
        userEmail: targetUser.email,
        userName: targetUser.name || targetUser.username,
        planName: plan.name,
        amount: proof.amount,
        currency: proof.currency,
        expiresAt
      });
    } catch (emailErr) {
      console.warn('Confirmation email notice:', emailErr);
    }

    res.json({
      success: true,
      emailSent: !!emailResult?.sent,
      message: `🎉 Payment verified! User ${targetUser.name || targetUser.username} has been upgraded to ${plan.name}.`,
      user: updatedUser
    });
  } catch (err) {
    console.error('Admin approve error:', err);
    res.status(500).json({ error: 'Failed to approve payment' });
  }
});

// POST /api/subscriptions/admin/reject
// John marks payment proof as rejected (e.g. fake transfer or funds not seen)
router.post('/admin/reject', adminMiddleware, async (req, res) => {
  try {
    const { proofId, reason = 'Payment could not be confirmed in bank records' } = req.body;
    if (!proofId) {
      return res.status(400).json({ error: 'Proof ID is required' });
    }

    const proof = db.findOne('transactions', t => t.id === proofId || t.reference === proofId);
    if (!proof) {
      return res.status(404).json({ error: 'Proof not found' });
    }
    if (proof.status !== 'pending_verification') {
      return res.status(409).json({ error: 'Only pending payment proofs can be rejected' });
    }

    const rejectionReason = typeof reason === 'string' && reason.trim()
      ? reason.trim()
      : 'Payment could not be confirmed in bank records';
    const now = new Date().toISOString();
    const confirmedBy = 'Okeke Chiemeria John (Admin)';

    await db.update('transactions', t => t.id === proof.id, {
      status: 'rejected',
      rejectionReason,
      rejectedBy: confirmedBy,
      rejectedAt: now
    });

    await db.update('payments', p => p.id === proof.id || p.proofReference === proof.transactionReference, {
      status: 'rejected',
      rejectionReason,
      confirmedBy,
      dateConfirmed: now
    });

    if (db.pool) {
      try {
        await db.pool.query(
          `UPDATE payments SET status = 'rejected', rejection_reason = $1, confirmed_by = $2, date_confirmed = $3 WHERE id = $4`,
          [rejectionReason, confirmedBy, now, proof.id]
        );
      } catch (pgErr) {
        console.error('Postgres payments reject update error:', pgErr);
      }
    }

    if (proof.userId) {
      const targetUser = db.findOne('users', u => u.id === proof.userId);
      if (targetUser) {
        await db.update('users', u => u.id === proof.userId, {
          isPro: isSubscriptionActive(targetUser),
          subscriptionStatus: isSubscriptionActive(targetUser) ? 'active' : 'rejected',
          rejectionReason,
          pendingPlan: null,
          pendingReference: null
        });
      }
    }

    res.json({
      success: true,
      message: `❌ Payment rejected: "${rejectionReason}". Access denied for user.`
    });
  } catch (err) {
    console.error('Admin reject error:', err);
    res.status(500).json({ error: 'Failed to reject proof' });
  }
});

// Automated bank approvals remain disabled until a signed, provider-verified webhook is configured.
router.post('/fidelity-webhook', (req, res) => {
  res.status(501).json({
    error: 'Automated bank verification is not configured. Payment proofs must be reviewed by an admin.'
  });
});

// POST /api/subscriptions/verify-nip
// Automated NIBSS Instant Payment (NIP) session ID validator & fraud detector
router.post('/verify-nip', (req, res) => {
  const { sessionID } = req.body;
  if (!sessionID) {
    return res.status(400).json({ error: 'Session ID required' });
  }

  const clean = String(sessionID).trim();
  const isLength30 = clean.length === 30;
  const isAllDigits = /^\d+$/.test(clean);

  const isValidFormat = isLength30 && isAllDigits;
  const riskScore = !isValidFormat ? 'HIGH_FRAUD_RISK' : 'FORMAT_VALID_PENDING_FIDELITY_CREDIT';

  res.json({
    success: true,
    sessionID: clean,
    isValidFormat,
    riskScore,
    reason: !isValidFormat 
      ? `Suspected Fake Transfer: Real NIBSS bank transfers have a 30-digit numeric session ID. Provided value is ${clean.length} characters.`
      : 'Session ID follows standard NIBSS format. Verify credit alert in your bank account before approval.'
  });
});

// POST /api/subscriptions/admin/reset-user
// Reset user back to Free tier
router.post('/admin/reset-user', adminMiddleware, async (req, res) => {
  try {
    const { userId } = req.body;
    const targetId = userId || 'demo-user-id';

    const updatedUser = await db.update('users', u => u.id === targetId, {
      isPro: false,
      proPlan: 'free',
      proPlanName: 'Free Tier',
      proBadge: 'FREE',
      proSubscribedAt: null,
      proExpiresAt: null,
      subscriptionStatus: 'none',
      pendingPlan: null,
      pendingReference: null
    });

    res.json({
      success: true,
      message: 'User reset to Free Tier',
      user: updatedUser
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// GET /api/subscriptions/admin/payments
// Protected admin endpoint to list all payments with filtering
router.get('/admin/payments', adminMiddleware, (req, res) => {
  try {
    const { status, search } = req.query;
    let list = db.find('payments', () => true) || [];

    if (list.length === 0) {
      db.migratePayments(db.data);
      list = db.find('payments', () => true) || [];
    }

    if (status && status !== 'all') {
      list = list.filter(p => p.status === status);
    }

    if (search) {
      const q = String(search).toLowerCase();
      list = list.filter(p =>
        (p.userName && p.userName.toLowerCase().includes(q)) ||
        (p.userEmail && p.userEmail.toLowerCase().includes(q)) ||
        (p.proofReference && p.proofReference.toLowerCase().includes(q)) ||
        (p.senderBank && p.senderBank.toLowerCase().includes(q)) ||
        (p.senderName && p.senderName.toLowerCase().includes(q)) ||
        (p.plan && p.plan.toLowerCase().includes(q))
      );
    }

    list.sort((a, b) => {
      if (a.status === 'pending' && b.status !== 'pending') return -1;
      if (b.status === 'pending' && a.status !== 'pending') return 1;
      return new Date(b.dateSubmitted || b.createdAt || 0) - new Date(a.dateSubmitted || a.createdAt || 0);
    });

    res.json({
      success: true,
      payments: list,
      totalCount: list.length,
      pendingCount: list.filter(p => p.status === 'pending').length,
      confirmedCount: list.filter(p => p.status === 'confirmed').length,
      rejectedCount: list.filter(p => p.status === 'rejected').length
    });
  } catch (err) {
    console.error('Admin fetch payments error:', err);
    res.status(500).json({ error: 'Failed to retrieve payment records' });
  }
});

// GET /api/subscriptions/admin/payments/csv
// Protected admin endpoint to download all payment records as CSV for tax/accounting
router.get('/admin/payments/csv', adminMiddleware, (req, res) => {
  try {
    let list = db.find('payments', () => true) || [];
    if (list.length === 0) {
      db.migratePayments(db.data);
      list = db.find('payments', () => true) || [];
    }

    list.sort((a, b) => new Date(b.dateSubmitted || 0) - new Date(a.dateSubmitted || 0));

    const escapeCsv = (val) => {
      if (val === null || val === undefined) return '""';
      const str = String(val).replace(/"/g, '""');
      return `"${str}"`;
    };

    const headers = [
      'Payment ID',
      'User ID',
      'User Name',
      'User Email',
      'Plan',
      'Amount',
      'Currency',
      'Date Submitted',
      'Proof Reference',
      'Sender Name',
      'Sender Bank',
      'Status',
      'Confirmed By',
      'Date Confirmed',
      'Rejection Reason'
    ];

    const rows = list.map(p => [
      escapeCsv(p.id),
      escapeCsv(p.userId),
      escapeCsv(p.userName),
      escapeCsv(p.userEmail),
      escapeCsv(p.plan),
      escapeCsv(p.amount),
      escapeCsv(p.currency),
      escapeCsv(p.dateSubmitted),
      escapeCsv(p.proofReference),
      escapeCsv(p.senderName),
      escapeCsv(p.senderBank),
      escapeCsv(p.status),
      escapeCsv(p.confirmedBy),
      escapeCsv(p.dateConfirmed),
      escapeCsv(p.rejectionReason)
    ].join(','));

    const csvContent = [headers.join(','), ...rows].join('\r\n');

    res.setHeader('Content-Type', 'text/csv; charset=utf-8');
    res.setHeader(
      'Content-Disposition',
      `attachment; filename="AuraAlarm-Payment-Records-${new Date().toISOString().split('T')[0]}.csv"`
    );
    res.status(200).send(csvContent);
  } catch (err) {
    console.error('CSV export error:', err);
    res.status(500).json({ error: 'Failed to export payment records CSV' });
  }
});

export default router;
