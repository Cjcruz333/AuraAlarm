import test from 'node:test';
import assert from 'node:assert/strict';
import { deriveStreakMetrics, shareStreakCardImage } from '../../../client/src/utils/streakShare.js';

test('deriveStreakMetrics uses real user data instead of hardcoded 21, 94%, or Master of Dawn', () => {
  const freshUser = { streak: 0, bestStreak: 0, totalWakes: 0, isPro: true, proBadge: 'PRO' };
  const fresh = deriveStreakMetrics(freshUser, []);
  assert.equal(fresh.streakDays, 0);
  assert.equal(fresh.consistencyScore, 0);
  assert.equal(fresh.title, 'Fresh Start');
  assert.equal(fresh.badgeText, 'PRO');

  const activeUser = { streak: 5, bestStreak: 10, totalWakes: 12, isPro: true, proBadge: 'FOUNDER VIP' };
  const logs = [
    { action: 'dismissed' },
    { action: 'dismissed' },
    { action: 'dismissed' },
    { action: 'snoozed' }
  ];
  const active = deriveStreakMetrics(activeUser, logs);
  assert.equal(active.streakDays, 5);
  assert.equal(active.consistencyScore, 75);
  assert.equal(active.title, 'Steady Riser');
  assert.equal(active.badgeText, 'FOUNDER VIP');
});

test('shareStreakCardImage uses Capacitor Filesystem + Share on Android native', async () => {
  let wroteArgs = null;
  let sharedArgs = null;
  const result = await shareStreakCardImage({
    dataUrl: 'data:image/png;base64,AAAA',
    blob: new Blob(['png'], { type: 'image/png' }),
    fileName: 'AuraAlarm-Streak-5Days.png',
    title: 'AuraAlarm 5-Day Wake Streak',
    text: 'Day 5 wake streak',
    deps: {
      isNativePlatform: () => true,
      Filesystem: {
        writeFile: async (args) => {
          wroteArgs = args;
          return { uri: 'file:///cache/AuraAlarm-Streak-5Days.png' };
        }
      },
      Share: {
        share: async (args) => {
          sharedArgs = args;
        }
      }
    }
  });

  assert.equal(result.method, 'capacitor');
  assert.equal(wroteArgs.path, 'AuraAlarm-Streak-5Days.png');
  assert.equal(wroteArgs.data, 'AAAA');
  assert.deepEqual(sharedArgs.files, ['file:///cache/AuraAlarm-Streak-5Days.png']);
});

test('shareStreakCardImage uses Web Share API with PNG file on phone browsers', async () => {
  let sharedPayload = null;
  const result = await shareStreakCardImage({
    dataUrl: 'data:image/png;base64,AAAA',
    blob: new Blob(['png'], { type: 'image/png' }),
    fileName: 'AuraAlarm-Streak-5Days.png',
    title: 'AuraAlarm 5-Day Wake Streak',
    text: 'Day 5 wake streak',
    deps: {
      isNativePlatform: () => false,
      navigator: {
        canShare: ({ files }) => Array.isArray(files) && files.length === 1 && files[0].type === 'image/png',
        share: async (payload) => {
          sharedPayload = payload;
        }
      }
    }
  });

  assert.equal(result.method, 'web-share');
  assert.equal(sharedPayload.files.length, 1);
  assert.equal(sharedPayload.files[0].name, 'AuraAlarm-Streak-5Days.png');
});

test('shareStreakCardImage downloads PNG and tells user to attach it when image sharing is unsupported', async () => {
  let downloaded = null;
  const result = await shareStreakCardImage({
    dataUrl: 'data:image/png;base64,AAAA',
    blob: new Blob(['png'], { type: 'image/png' }),
    fileName: 'AuraAlarm-Streak-5Days.png',
    title: 'AuraAlarm 5-Day Wake Streak',
    text: 'Day 5 wake streak',
    deps: {
      isNativePlatform: () => false,
      navigator: { canShare: () => false, share: async () => {} },
      downloadFn: (url, name) => {
        downloaded = { url, name };
      }
    }
  });

  assert.equal(result.method, 'download');
  assert.equal(downloaded.name, 'AuraAlarm-Streak-5Days.png');
  assert.match(result.message, /attach/i);
});
