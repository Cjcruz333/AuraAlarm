import express from 'express';
import { db } from '../db.js';
import { authMiddleware } from '../middleware/auth.js';

const router = express.Router();

// GET /stats/dashboard - Get overall historical statistics, streaks, and badges
router.get('/dashboard', authMiddleware, (req, res) => {
  try {
    const user = db.findOne('users', u => u.id === req.user.id);
    if (!user) {
      return res.status(404).json({ error: 'User not found' });
    }

    const streak = Number.isFinite(Number(user.streak)) ? Number(user.streak) : 0;
    const bestStreak = Number.isFinite(Number(user.bestStreak)) ? Number(user.bestStreak) : 0;
    const totalWakes = Number.isFinite(Number(user.totalWakes)) ? Number(user.totalWakes) : 0;

    const sleepSessions = db.find('sleepSessions', s => s.userId === req.user.id);
    const fitnessLogs = db.find('fitnessLogs', l => l.userId === req.user.id);
    const pings = db.find('lovedOnePings', p => p.userId === req.user.id);
    const alarms = db.find('alarms', a => a.userId === req.user.id);

    const daysOfWeek = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    const weeklyData = [];
    for (let i = 6; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      const dayName = daysOfWeek[d.getDay()];
      const dateStr = d.toISOString().split('T')[0];
      const awakeToday = user.lastAwakeDate === dateStr;
      weeklyData.push({
        day: dayName,
        date: dateStr,
        wakeTime: awakeToday ? 'Recorded' : '—',
        targetTime: alarms[0]?.time || '—',
        varianceMinutes: 0,
        consistencyScore: awakeToday ? 100 : 0,
        sleepHours: 0
      });
    }

    const badges = [
      { id: 'early_bird', name: 'Dawn Chaser', description: '5-day wake streak', icon: 'Sun', unlocked: streak >= 5, progress: Math.min(100, (streak / 5) * 100) },
      { id: 'zen_sleeper', name: 'Deep Rest Master', description: '2+ sleep aid sessions', icon: 'Moon', unlocked: sleepSessions.length >= 2, progress: Math.min(100, (sleepSessions.length / 2) * 100) },
      { id: 'vitality_streak', name: 'Vitality Champion', description: '1+ morning fitness routine', icon: 'Flame', unlocked: fitnessLogs.length >= 1, progress: Math.min(100, (fitnessLogs.length / 1) * 100) },
      { id: 'peace_guardian', name: 'Guardian of Peace', description: '1+ peace-of-mind check-in', icon: 'Heart', unlocked: pings.length >= 1, progress: Math.min(100, (pings.length / 1) * 100) }
    ];

    const avgSleepHours = sleepSessions.length > 0
      ? Number((sleepSessions.reduce((sum, s) => sum + (Number(s.durationMinutes) || 0) / 60, 0) / sleepSessions.length).toFixed(1))
      : 0;
    const consistencyOverall = totalWakes > 0 && bestStreak > 0
      ? Math.min(100, Math.round((streak / Math.max(bestStreak, streak)) * 100))
      : null;

    res.json({
      streak,
      bestStreak,
      totalWakes,
      activeAlarmsCount: alarms.filter(a => a.active).length,
      avgSleepHours,
      consistencyOverall,
      weeklyData,
      badges,
      totalSleepSessions: sleepSessions.length,
      totalWorkoutsCompleted: fitnessLogs.length
    });
  } catch (err) {
    console.error('Fetch stats error:', err);
    res.status(500).json({ error: 'Failed to retrieve statistics' });
  }
});

export default router;
