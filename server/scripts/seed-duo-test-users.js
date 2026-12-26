import 'dotenv/config';
import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { db } from '../src/db.js';

if (process.env.ALLOW_TEST_SEED !== 'true') {
  console.error('Refusing to run: set ALLOW_TEST_SEED=true only on your STAGING database.');
  process.exit(1);
}

const ownerPassword = process.env.DUO_TEST_OWNER_PASSWORD;
const partnerPassword = process.env.DUO_TEST_PARTNER_PASSWORD;
if (!ownerPassword || !partnerPassword) {
  console.error('Set DUO_TEST_OWNER_PASSWORD and DUO_TEST_PARTNER_PASSWORD in your environment before running.');
  process.exit(1);
}

await db.initialize();

const nowIso = new Date().toISOString();
const ownerExpiresIso = new Date(Date.now() + 30 * 86400000).toISOString();
const expiredTrialIso = new Date(Date.now() - 86400000).toISOString();

const ownerHash = await bcrypt.hash(ownerPassword, 10);
const partnerHash = await bcrypt.hash(partnerPassword, 10);

const ownerEmail = 'duo-owner@test.auraalarm.local';
const partnerEmail = 'duo-partner@test.auraalarm.local';

await db.mutate(data => {
  if (!data.users) data.users = [];
  data.users = data.users.filter(u => u.email !== ownerEmail && u.email !== partnerEmail);

  data.users.push({
    id: uuidv4(),
    username: 'duo_test_owner',
    name: 'Duo Test Owner',
    email: ownerEmail,
    passwordHash: ownerHash,
    role: 'user',
    emailVerified: true,
    isPro: true,
    proPlan: 'pro_duo',
    proPlanName: 'Aura Duo Couples Pass',
    proBadge: 'DUO VIP',
    subscriptionStatus: 'active',
    proExpiresAt: ownerExpiresIso,
    streak: 0,
    bestStreak: 0,
    totalWakes: 0,
    awakeDates: [],
    lastAwakeDate: null,
    lovedOne: {
      name: 'Duo Test Partner',
      relationship: 'Partner',
      message: 'Good morning!',
      notifyOnWake: true,
      shareLocation: false
    },
    createdAt: nowIso
  });

  data.users.push({
    id: uuidv4(),
    username: 'duo_test_partner',
    name: 'Duo Test Partner',
    email: partnerEmail,
    passwordHash: partnerHash,
    role: 'user',
    emailVerified: true,
    isPro: false,
    proPlan: null,
    subscriptionStatus: 'free',
    trialEndsAt: expiredTrialIso,
    streak: 0,
    bestStreak: 0,
    totalWakes: 0,
    awakeDates: [],
    lastAwakeDate: null,
    lovedOne: {
      name: 'Duo Test Owner',
      relationship: 'Partner',
      message: 'Good morning!',
      notifyOnWake: true,
      shareLocation: false
    },
    createdAt: nowIso
  });
});

console.log('Seeded staging Duo test accounts:', ownerEmail, 'and', partnerEmail);
await db.close();
