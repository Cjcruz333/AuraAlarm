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

if (ownerPassword !== ownerPassword.trim() || partnerPassword !== partnerPassword.trim()) {
  console.warn('Warning: one of the test password env vars has leading or trailing whitespace. Login does not trim passwords.');
}

await db.initialize();

const nowIso = new Date().toISOString();
const ownerExpiresIso = new Date(Date.now() + 30 * 86400000).toISOString();
const expiredTrialIso = new Date(Date.now() - 86400000).toISOString();

const ownerHash = await bcrypt.hash(ownerPassword, 10);
const partnerHash = await bcrypt.hash(partnerPassword, 10);

const ownerEmail = 'duo-owner@test.auraalarm.local';
const partnerEmail = 'duo-partner@test.auraalarm.local';
const ownerUsername = 'duo_test_owner';
const partnerUsername = 'duo_test_partner';

await db.mutate(data => {
  if (!data.users) data.users = [];

  const upsert = (matchFn, build) => {
    const idx = data.users.findIndex(matchFn);
    if (idx >= 0) {
      data.users[idx] = { ...data.users[idx], ...build(data.users[idx]) };
    } else {
      data.users.push(build(null));
    }
  };

  upsert(
    u => String(u.email || '').trim().toLowerCase() === ownerEmail || String(u.username || '').trim().toLowerCase() === ownerUsername,
    existing => ({
      id: existing?.id || uuidv4(),
      username: ownerUsername,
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
      streak: existing?.streak ?? 0,
      bestStreak: existing?.bestStreak ?? 0,
      totalWakes: existing?.totalWakes ?? 0,
      awakeDates: Array.isArray(existing?.awakeDates) ? existing.awakeDates : [],
      lastAwakeDate: existing?.lastAwakeDate ?? null,
      lovedOne: existing?.lovedOne || {
        name: 'Duo Test Partner',
        relationship: 'Partner',
        message: 'Good morning!',
        notifyOnWake: true,
        shareLocation: false
      },
      createdAt: existing?.createdAt || nowIso
    })
  );

  upsert(
    u => String(u.email || '').trim().toLowerCase() === partnerEmail || String(u.username || '').trim().toLowerCase() === partnerUsername,
    existing => ({
      id: existing?.id || uuidv4(),
      username: partnerUsername,
      name: 'Duo Test Partner',
      email: partnerEmail,
      passwordHash: partnerHash,
      role: 'user',
      emailVerified: true,
      isPro: false,
      proPlan: null,
      subscriptionStatus: 'free',
      trialEndsAt: expiredTrialIso,
      streak: existing?.streak ?? 0,
      bestStreak: existing?.bestStreak ?? 0,
      totalWakes: existing?.totalWakes ?? 0,
      awakeDates: Array.isArray(existing?.awakeDates) ? existing.awakeDates : [],
      lastAwakeDate: existing?.lastAwakeDate ?? null,
      lovedOne: existing?.lovedOne || {
        name: 'Duo Test Owner',
        relationship: 'Partner',
        message: 'Good morning!',
        notifyOnWake: true,
        shareLocation: false
      },
      createdAt: existing?.createdAt || nowIso
    })
  );
});

// Read both accounts back directly from persistent storage and verify password hashes match login rules
let storedUsers = [];
if (db.pool) {
  const result = await db.pool.query("SELECT payload->'users' AS users FROM auraalarm_state WHERE id = 1");
  storedUsers = Array.isArray(result.rows?.[0]?.users) ? result.rows[0].users : [];
} else {
  const reloaded = db.load();
  storedUsers = Array.isArray(reloaded?.users) ? reloaded.users : [];
}

const findStored = (email) =>
  storedUsers.find(u => String(u.email || '').trim().toLowerCase() === email);

const ownerRow = findStored(ownerEmail);
const partnerRow = findStored(partnerEmail);

if (!ownerRow || !partnerRow) {
  console.error('Read-back verification failed: one or both test accounts were not found in the database.');
  await db.close();
  process.exit(1);
}

const ownerMatches = await bcrypt.compare(ownerPassword, ownerRow.passwordHash);
const partnerMatches = await bcrypt.compare(partnerPassword, partnerRow.passwordHash);

if (!ownerMatches || !partnerMatches) {
  console.error('Read-back verification failed: stored password hash does not match the provided test password.');
  await db.close();
  process.exit(1);
}

console.log('Confirmed in database (password check PASSED):');
console.log(` - ${ownerRow.email} (username: ${ownerRow.username}, id: ${ownerRow.id}, proPlan: ${ownerRow.proPlan}, status: ${ownerRow.subscriptionStatus})`);
console.log(` - ${partnerRow.email} (username: ${partnerRow.username}, id: ${partnerRow.id}, proPlan: ${partnerRow.proPlan}, status: ${partnerRow.subscriptionStatus})`);
console.log('Note: If the staging Render web service was already running, restart/redeploy it so it reloads users from PostgreSQL into memory.');

await db.close();
