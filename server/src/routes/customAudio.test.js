import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import jwt from 'jsonwebtoken';
import { db } from '../db.js';
import { JWT_SECRET } from '../middleware/auth.js';
import alarmRoutes from './alarms.js';

test('POST /api/alarms/upload-sound returns 503 while custom audio uploads are paused', async () => {
  const originalData = JSON.parse(JSON.stringify(db.data));
  const originalSave = db.save.bind(db);
  db.save = () => {};
  db.data = {
    ...originalData,
    users: [
      {
        id: 'u-pro-audio',
        email: 'pro-audio@example.com',
        isPro: true,
        subscriptionStatus: 'active',
        proExpiresAt: new Date(Date.now() + 7 * 86400000).toISOString()
      }
    ]
  };

  const app = express();
  app.use(express.json());
  app.use('/api/alarms', alarmRoutes);
  const server = app.listen(0);
  const { port } = server.address();
  const token = jwt.sign({ id: 'u-pro-audio', email: 'pro-audio@example.com' }, JWT_SECRET, { expiresIn: '1h' });

  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/alarms/upload-sound`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` }
    });
    assert.equal(res.status, 503);
    const body = await res.json();
    assert.match(body.error, /temporarily unavailable/i);
  } finally {
    server.close();
    db.data = originalData;
    db.save = originalSave;
  }
});

test('audioEngine.playAlarmSound falls back to /alarm_chime.wav when custom sound fails', async () => {
  const attemptedUrls = [];
  const originalAudio = globalThis.Audio;
  const originalWindow = globalThis.window;

  class MockAudio {
    constructor(src) {
      this.src = src;
      this.muted = false;
      this.loop = false;
      this.volume = 1;
      this.currentTime = 0;
      this.onerror = null;
    }
    play() {
      attemptedUrls.push(this.src);
      if (this.src && !this.src.endsWith('/alarm_chime.wav') && !this.src.endsWith('/silence.wav')) {
        const err = new Error('404 Not Found');
        err.name = 'NotSupportedError';
        return Promise.reject(err);
      }
      return Promise.resolve();
    }
    pause() {}
  }

  class MockAudioContext {
    constructor() {
      this.state = 'running';
      this.currentTime = 0;
      this.destination = {};
    }
    createGain() {
      return { gain: { value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
    }
    createOscillator() {
      return { type: 'sine', frequency: { setValueAtTime() {} }, connect() {}, start() {}, stop() {} };
    }
    createBuffer() { return {}; }
    createBufferSource() { return { buffer: null, connect() {}, start() {} }; }
    resume() { return Promise.resolve(); }
  }

  globalThis.Audio = MockAudio;
  globalThis.window = {
    AudioContext: MockAudioContext,
    addEventListener() {}
  };

  try {
    const { audioEngine } = await import('../../../client/src/services/audioService.js');
    audioEngine.alarmChimePlayer = null;
    await audioEngine.playAlarmSound('gentle_chimes', 'https://auraalarm.onrender.com/uploads/missing-sound.mp3');
    assert.deepEqual(attemptedUrls, [
      'https://auraalarm.onrender.com/uploads/missing-sound.mp3',
      '/alarm_chime.wav'
    ]);
    assert.equal(audioEngine.audioState, 'playing');
    audioEngine.stopAlarmSound();
  } finally {
    globalThis.Audio = originalAudio;
    globalThis.window = originalWindow;
  }
});
