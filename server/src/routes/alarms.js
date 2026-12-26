import express from 'express';
import { v4 as uuidv4 } from 'uuid';
import multer from 'multer';
import path from 'path';
import { db, UPLOADS_DIR } from '../db.js';
import {
  FREE_MAX_ACTIVE_ALARMS,
  FREE_STANDARD_SOUND_ID,
  FREE_STANDARD_SOUND_NAME,
  authMiddleware,
  isSubscriptionActive,
  subscriberMiddleware
} from '../middleware/auth.js';
import { getActiveDuoLinkForUser, canShareInDuo } from './duo.js';

const router = express.Router();

const getUserPlanContext = (userId) => {
  const user = db.findOne('users', u => u.id === userId);
  return {
    user,
    isPremium: isSubscriptionActive(user)
  };
};

const hasPremiumAlarmFields = (body = {}, existing = null) => {
  const checkChangedString = (field) => {
    if (body[field] === undefined) return false;
    const val = typeof body[field] === 'string' ? body[field].trim() : '';
    if (!val) return false;
    if (!existing) return true;
    return val !== String(existing[field] || '').trim();
  };

  if (body.soundId !== undefined) {
    const requestedSound = String(body.soundId || '').trim();
    if (requestedSound && requestedSound !== FREE_STANDARD_SOUND_ID) {
      if (!existing || requestedSound !== existing.soundId) {
        return true;
      }
    }
  }

  return (
    checkChangedString('customSoundUrl') ||
    checkChangedString('photoUrl') ||
    checkChangedString('lovedOneName') ||
    checkChangedString('customMessage') ||
    checkChangedString('e2eeEncryptedNotes')
  );
};

// Audio upload storage
const audioStorage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, UPLOADS_DIR);
  },
  filename: (req, file, cb) => {
    const ext = path.extname(file.originalname);
    cb(null, `sound-${Date.now()}-${uuidv4()}${ext}`);
  }
});

const uploadAudio = multer({
  storage: audioStorage,
  limits: { fileSize: 25 * 1024 * 1024 }, // 25MB max
  fileFilter: (req, file, cb) => {
    if (file.mimetype.startsWith('audio/') || file.originalname.match(/\.(mp3|wav|ogg|m4a|aac)$/i)) {
      cb(null, true);
    } else {
      cb(new Error('Only audio files are allowed'));
    }
  }
});

// Seed default alarms for demo
const seedDefaultAlarms = (userId) => {
  const existing = db.find('alarms', a => a.userId === userId);
  if (existing.length === 0) {
    db.insert('alarms', {
      id: 'alarm-1',
      userId,
      label: 'Morning Rise & Radiance',
      time: '06:30',
      days: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'],
      active: true,
      soundId: 'gentle_chimes',
      soundName: 'Gentle Dawn Chimes',
      customSoundUrl: '',
      photoUrl: 'https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=500&auto=format&fit=crop&q=80',
      lovedOneName: 'Sarah',
      greetingEnabled: true,
      speechGreeting: true,
      e2eeEncryptedNotes: '',
      snoozeCount: 0,
      createdAt: new Date().toISOString()
    });

    db.insert('alarms', {
      id: 'alarm-2',
      userId,
      label: 'Weekend Energy & Stretch',
      time: '08:00',
      days: ['Sat', 'Sun'],
      active: true,
      soundId: 'zen_breeze',
      soundName: 'Zen Garden Breeze',
      customSoundUrl: '',
      photoUrl: 'https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=500&auto=format&fit=crop&q=80',
      lovedOneName: 'Sarah',
      greetingEnabled: true,
      speechGreeting: true,
      e2eeEncryptedNotes: '',
      snoozeCount: 0,
      createdAt: new Date().toISOString()
    });
  }
};
if (process.env.NODE_ENV !== 'production' && !process.env.DATABASE_URL) {
  seedDefaultAlarms('demo-user-id');
}

// GET /alarms
router.get('/', authMiddleware, async (req, res) => {
  try {
    const { isPremium } = getUserPlanContext(req.user.id);
    let alarms = db.find('alarms', a => a.userId === req.user.id);
    let downgradedActiveCount = 0;

    if (!isPremium) {
      const activeIds = alarms.filter(a => a.active !== false).map(a => a.id);
      if (activeIds.length > FREE_MAX_ACTIVE_ALARMS) {
        const idsToPause = new Set(activeIds.slice(FREE_MAX_ACTIVE_ALARMS));
        downgradedActiveCount = idsToPause.size;
        await db.mutate(data => {
          data.alarms = (data.alarms || []).map(a =>
            a.userId === req.user.id && idsToPause.has(a.id)
              ? { ...a, active: false, updatedAt: new Date().toISOString() }
              : a
          );
        });
        alarms = db.find('alarms', a => a.userId === req.user.id);
      }
    }

    res.json({
      alarms,
      freePlan: !isPremium,
      maxActiveAlarms: isPremium ? null : FREE_MAX_ACTIVE_ALARMS,
      downgradedActiveCount
    });
  } catch (err) {
    console.error('Fetch alarms error:', err);
    res.status(500).json({ error: 'Failed to retrieve alarms' });
  }
});

// POST /alarms
router.post('/', authMiddleware, async (req, res) => {
  try {
    const { isPremium } = getUserPlanContext(req.user.id);
    const {
      label,
      time,
      days = [],
      active = true,
      soundId = FREE_STANDARD_SOUND_ID,
      soundName = FREE_STANDARD_SOUND_NAME,
      customSoundUrl = '',
      photoUrl = '',
      lovedOneName = '',
      customMessage = '',
      greetingEnabled = true,
      speechGreeting = true,
      e2eeEncryptedNotes = ''
    } = req.body;

    if (!time) {
      return res.status(400).json({ error: 'Alarm time is required (HH:MM format)' });
    }

    if (!isPremium) {
      if (hasPremiumAlarmFields(req.body)) {
        return res.status(403).json({
          error: 'Upgrade to Aura Pro to use premium alarm sounds, loved-one greetings, or personal notes.',
          code: 'SUBSCRIPTION_REQUIRED'
        });
      }

      if (Boolean(active)) {
        const activeCount = db.find('alarms', a => a.userId === req.user.id && a.active !== false).length;
        if (activeCount >= FREE_MAX_ACTIVE_ALARMS) {
          return res.status(403).json({
            error: `Free plan allows up to ${FREE_MAX_ACTIVE_ALARMS} active alarms. Turn one off or upgrade to Aura Pro for unlimited alarms.`,
            code: 'FREE_PLAN_ALARM_LIMIT',
            maxActiveAlarms: FREE_MAX_ACTIVE_ALARMS
          });
        }
      }
    }

    const newAlarm = {
      id: uuidv4(),
      userId: req.user.id,
      label: label || 'Alarm',
      time,
      days,
      active: Boolean(active),
      soundId: isPremium ? soundId : FREE_STANDARD_SOUND_ID,
      soundName: isPremium ? soundName : FREE_STANDARD_SOUND_NAME,
      customSoundUrl: isPremium ? customSoundUrl : '',
      photoUrl: isPremium ? photoUrl : '',
      lovedOneName: isPremium ? lovedOneName : '',
      customMessage: isPremium ? customMessage : '',
      greetingEnabled: isPremium ? Boolean(greetingEnabled) : false,
      speechGreeting: isPremium ? Boolean(speechGreeting) : false,
      e2eeEncryptedNotes: isPremium ? e2eeEncryptedNotes : '',
      snoozeCount: 0,
      createdAt: new Date().toISOString()
    };

    await db.insert('alarms', newAlarm);
    res.status(201).json({ alarm: newAlarm });
  } catch (err) {
    console.error('Create alarm error:', err);
    res.status(500).json({ error: 'Failed to create alarm' });
  }
});

// PUT /alarms/:id
router.put('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isPremium } = getUserPlanContext(req.user.id);
    const existing = db.findOne('alarms', a => a.id === id && a.userId === req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Alarm not found' });
    }

    let updatePayload = req.body;
    if (!isPremium) {
      if (hasPremiumAlarmFields(req.body, existing)) {
        return res.status(403).json({
          error: 'Upgrade to Aura Pro to use premium alarm sounds, loved-one greetings, or personal notes.',
          code: 'SUBSCRIPTION_REQUIRED'
        });
      }

      const wantsActive = req.body.active !== undefined ? Boolean(req.body.active) : existing.active;
      if (wantsActive && !existing.active) {
        const activeCount = db.find('alarms', a => a.userId === req.user.id && a.id !== id && a.active !== false).length;
        if (activeCount >= FREE_MAX_ACTIVE_ALARMS) {
          return res.status(403).json({
            error: `Free plan allows up to ${FREE_MAX_ACTIVE_ALARMS} active alarms. Turn one off or upgrade to Aura Pro for unlimited alarms.`,
            code: 'FREE_PLAN_ALARM_LIMIT',
            maxActiveAlarms: FREE_MAX_ACTIVE_ALARMS
          });
        }
      }

      // Allow free-plan fields only, preserving any existing trial-saved premium data intact
      updatePayload = {};
      if (req.body.label !== undefined) updatePayload.label = req.body.label;
      if (req.body.time !== undefined) updatePayload.time = req.body.time;
      if (req.body.days !== undefined) updatePayload.days = req.body.days;
      if (req.body.active !== undefined) updatePayload.active = Boolean(req.body.active);
      if (req.body.snoozeCount !== undefined) updatePayload.snoozeCount = req.body.snoozeCount;
      if (req.body.soundId === FREE_STANDARD_SOUND_ID) {
        updatePayload.soundId = FREE_STANDARD_SOUND_ID;
        updatePayload.soundName = FREE_STANDARD_SOUND_NAME;
      }
    }

    const updated = await db.update('alarms', a => a.id === id, updatePayload);
    if (
      typeof existing.photoUrl === 'string' &&
      existing.photoUrl.startsWith('/uploads/') &&
      updated?.photoUrl !== existing.photoUrl
    ) {
      const stillUsedOnLovedOne = db.findOne('users', u => u.id === req.user.id)?.lovedOne?.photoUrl === existing.photoUrl;
      const stillUsedOnOtherAlarm = db.find('alarms', a => a.userId === req.user.id && a.id !== id && a.photoUrl === existing.photoUrl).length > 0;
      if (!stillUsedOnLovedOne && !stillUsedOnOtherAlarm) {
        await db.deletePhoto(path.basename(existing.photoUrl), req.user.id);
      }
    }
    res.json({ alarm: updated });
  } catch (err) {
    console.error('Update alarm error:', err);
    res.status(500).json({ error: 'Failed to update alarm' });
  }
});

// PATCH /alarms/:id/toggle
router.patch('/:id/toggle', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const { isPremium } = getUserPlanContext(req.user.id);
    const existing = db.findOne('alarms', a => a.id === id && a.userId === req.user.id);
    if (!existing) {
      return res.status(404).json({ error: 'Alarm not found' });
    }

    const nextActive = !existing.active;
    if (!isPremium && nextActive) {
      const activeCount = db.find('alarms', a => a.userId === req.user.id && a.id !== id && a.active !== false).length;
      if (activeCount >= FREE_MAX_ACTIVE_ALARMS) {
        return res.status(403).json({
          error: `Free plan allows up to ${FREE_MAX_ACTIVE_ALARMS} active alarms. Turn one off or upgrade to Aura Pro for unlimited alarms.`,
          code: 'FREE_PLAN_ALARM_LIMIT',
          maxActiveAlarms: FREE_MAX_ACTIVE_ALARMS
        });
      }
    }

    const updated = await db.update('alarms', a => a.id === id, { active: nextActive });
    res.json({ alarm: updated });
  } catch (err) {
    console.error('Toggle alarm error:', err);
    res.status(500).json({ error: 'Failed to toggle alarm' });
  }
});

// DELETE /alarms/:id
router.delete('/:id', authMiddleware, async (req, res) => {
  try {
    const { id } = req.params;
    const existing = db.findOne('alarms', a => a.id === id && a.userId === req.user.id);
    const success = await db.delete('alarms', a => a.id === id && a.userId === req.user.id);
    if (!success) {
      return res.status(404).json({ error: 'Alarm not found or already deleted' });
    }
    if (typeof existing?.photoUrl === 'string' && existing.photoUrl.startsWith('/uploads/')) {
      const stillUsedOnLovedOne = db.findOne('users', u => u.id === req.user.id)?.lovedOne?.photoUrl === existing.photoUrl;
      const stillUsedOnOtherAlarm = db.find('alarms', a => a.userId === req.user.id && a.photoUrl === existing.photoUrl).length > 0;
      if (!stillUsedOnLovedOne && !stillUsedOnOtherAlarm) {
        await db.deletePhoto(path.basename(existing.photoUrl), req.user.id);
      }
    }
    res.json({ message: 'Alarm deleted successfully' });
  } catch (err) {
    console.error('Delete alarm error:', err);
    res.status(500).json({ error: 'Failed to delete alarm' });
  }
});

// POST /alarms/:id/dismiss - Record awake event, update streak, notify loved one (Pro/trial only)
router.post('/:id/dismiss', authMiddleware, async (req, res) => {
  try {
    const { isTest, isSnooze, dismissedAt, tzOffsetMinutes } = req.body || {};
    if (isTest || isSnooze) {
      return res.json({ message: 'Test or snooze dismissed without counting.', ignored: true });
    }

    const { user, isPremium } = getUserPlanContext(req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const nowMs = Date.now();
    const parsedDismissMs = dismissedAt ? Date.parse(dismissedAt) : NaN;
    const eventMs = Number.isFinite(parsedDismissMs) && parsedDismissMs <= nowMs + 5 * 60 * 1000 && parsedDismissMs >= nowMs - 30 * 86400000
      ? parsedDismissMs
      : nowMs;
    const rawOffset = Number(tzOffsetMinutes);
    const offsetMinutes = Number.isFinite(rawOffset) && rawOffset >= -720 && rawOffset <= 840 ? Math.trunc(rawOffset) : 0;
    const eventDay = new Date(eventMs + offsetMinutes * 60000).toISOString().split('T')[0];

    const currentStreak = Number.isFinite(Number(user.streak)) ? Number(user.streak) : 0;
    const existingAwakeDates = Array.isArray(user.awakeDates) ? user.awakeDates : [];
    const alreadyCountedToday = existingAwakeDates.includes(eventDay) || user.lastAwakeDate === eventDay;
    const newStreak = alreadyCountedToday ? currentStreak : currentStreak + 1;
    const bestStreak = Math.max(newStreak, Number(user.bestStreak) || 0);
    const totalWakes = (Number(user.totalWakes) || 0) + 1;
    const nextAwakeDates = alreadyCountedToday
      ? existingAwakeDates
      : [...new Set([...existingAwakeDates, eventDay])].sort().slice(-365);
    const nextLastAwakeDate = (!user.lastAwakeDate || eventDay > user.lastAwakeDate)
      ? eventDay
      : user.lastAwakeDate;

    await db.update('users', u => u.id === req.user.id, {
      streak: newStreak,
      bestStreak,
      totalWakes,
      awakeDates: nextAwakeDates,
      lastAwakeDate: nextLastAwakeDate
    });

    if (!isPremium) {
      return res.json({
        message: 'Alarm dismissed.',
        freePlan: true,
        streak: newStreak,
        bestStreak,
        totalWakes,
        lastAwakeDate: nextLastAwakeDate,
        countedDate: eventDay,
        alreadyCountedToday
      });
    }

    // Record in-app wake-up ping if enabled (respects Duo sharing toggle; no SMS or location tracking)
    const activeLink = getActiveDuoLinkForUser(user.id);
    const sharedWithDuo = activeLink ? canShareInDuo(activeLink, user.id) : false;
    if ((user.lovedOne && user.lovedOne.notifyOnWake) || sharedWithDuo) {
      await db.insert('lovedOnePings', {
        id: uuidv4(),
        userId: user.id,
        userName: user.name || user.username,
        lovedOneName: user.lovedOne?.name || 'Partner',
        timestamp: new Date(eventMs).toISOString(),
        status: 'WOKE_UP_ON_TIME',
        message: `${user.name || user.username} woke up and dismissed their alarm.`,
        location: 'In-app wake-up',
        sharedWithDuo
      });
    }

    res.json({
      message: 'Alarm dismissed. Streak updated & loved one notified!',
      streak: newStreak,
      bestStreak,
      totalWakes,
      lastAwakeDate: nextLastAwakeDate,
      countedDate: eventDay,
      alreadyCountedToday
    });
  } catch (err) {
    console.error('Dismiss alarm error:', err);
    res.status(500).json({ error: 'Failed to process alarm dismissal' });
  }
});

// POST /alarms/upload-sound - Temporarily disabled until persistent audio storage is ready
router.post('/upload-sound', subscriberMiddleware, (req, res) => {
  return res.status(503).json({
    error: 'Custom audio uploads are temporarily unavailable while we upgrade file storage. Built-in alarm sounds work normally.'
  });
});

export default router;
