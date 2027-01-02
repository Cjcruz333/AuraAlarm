import { Capacitor } from '@capacitor/core';
import { Share } from '@capacitor/share';
import { Filesystem, Directory } from '@capacitor/filesystem';

export function getStreakTitle(streakDays) {
  if (streakDays >= 30) return 'Dawn Master';
  if (streakDays >= 14) return 'Rising Champion';
  if (streakDays >= 7) return 'Week Warrior';
  if (streakDays >= 3) return 'Steady Riser';
  return 'Fresh Start';
}

export function deriveStreakMetrics(user, logs = []) {
  const rawStreak = Number(user?.streak);
  const streakDays = Number.isFinite(rawStreak) ? Math.max(0, Math.floor(rawStreak)) : 0;

  const rawBest = Number(user?.bestStreak);
  const bestStreak = Number.isFinite(rawBest) ? Math.max(streakDays, Math.floor(rawBest)) : streakDays;

  const rawWakes = Number(user?.totalWakes);
  const totalWakes = Number.isFinite(rawWakes) ? Math.max(0, Math.floor(rawWakes)) : 0;

  let consistencyScore = 0;
  const completedLogs = Array.isArray(logs)
    ? logs.filter(l => l?.action === 'dismissed' || l?.action === 'snoozed')
    : [];
  if (completedLogs.length > 0) {
    const dismissedCount = completedLogs.filter(l => l.action === 'dismissed').length;
    consistencyScore = Math.round((dismissedCount / completedLogs.length) * 100);
  } else if (bestStreak > 0) {
    consistencyScore = Math.min(100, Math.round((streakDays / Math.max(bestStreak, streakDays)) * 100));
  }

  const title = getStreakTitle(streakDays);
  const badgeText = user?.proBadge ? String(user.proBadge) : (user?.isPro ? 'PRO' : 'STREAK');

  return {
    streakDays,
    bestStreak,
    totalWakes,
    consistencyScore,
    title,
    badgeText
  };
}

export function renderStreakCardCanvas({
  streakDays,
  consistencyScore,
  title,
  customQuote,
  selectedSkin = 'gold',
  badgeText = 'PRO',
  isVip = true
}) {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');

  const grad = ctx.createLinearGradient(0, 0, 1200, 630);
  if (selectedSkin === 'gold') {
    grad.addColorStop(0, '#1a1300');
    grad.addColorStop(0.5, '#0a0d14');
    grad.addColorStop(1, '#2a1a00');
  } else if (selectedSkin === 'astral') {
    grad.addColorStop(0, '#0f051d');
    grad.addColorStop(0.5, '#0a0d14');
    grad.addColorStop(1, '#1b0a2a');
  } else if (selectedSkin === 'diamond') {
    grad.addColorStop(0, '#001a24');
    grad.addColorStop(0.5, '#0a0d14');
    grad.addColorStop(1, '#002633');
  } else {
    grad.addColorStop(0, '#0a0d14');
    grad.addColorStop(1, '#151922');
  }

  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, 1200, 630);

  ctx.lineWidth = 12;
  ctx.strokeStyle = selectedSkin === 'gold' ? '#f59e0b' : '#6366f1';
  ctx.strokeRect(30, 30, 1140, 570);

  ctx.fillStyle = selectedSkin === 'gold' ? '#f59e0b' : '#818cf8';
  ctx.font = 'bold 28px "Plus Jakarta Sans", sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText(
    isVip ? `${badgeText} • DAILY WAKE STREAK` : 'DAILY WAKE STREAK • AURAALARM',
    600,
    120
  );

  ctx.fillStyle = '#ffffff';
  ctx.font = '900 96px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`${streakDays} ${streakDays === 1 ? 'WAKE-UP DAY' : 'WAKE-UP DAYS'}`, 600, 260);

  ctx.fillStyle = '#10b981';
  ctx.font = '600 32px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`Consistency Score: ${consistencyScore}% • ${title}`, 600, 320);

  ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
  if (typeof ctx.roundRect === 'function') {
    ctx.roundRect(150, 370, 900, 90, 20);
  } else {
    ctx.fillRect(150, 370, 900, 90);
  }
  ctx.fill();

  ctx.fillStyle = '#e2e8f0';
  ctx.font = 'italic 28px "Plus Jakarta Sans", sans-serif';
  ctx.fillText(`"${customQuote}"`, 600, 425);

  ctx.fillStyle = '#94a3b8';
  ctx.font = 'bold 22px monospace';
  ctx.fillText('AURAALARM • SMART ALARM & SLEEP AID', 600, 540);

  return canvas;
}

export function canvasToPngBlob(canvas) {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      if (blob) resolve(blob);
      else reject(new Error('Could not generate PNG image'));
    }, 'image/png');
  });
}

export function triggerPngDownload(dataUrl, fileName) {
  const link = document.createElement('a');
  link.download = fileName;
  link.href = dataUrl;
  link.click();
}

export async function shareStreakCardImage({
  dataUrl,
  blob,
  fileName,
  title,
  text,
  deps = {}
}) {
  const isNative = typeof deps.isNativePlatform === 'function'
    ? deps.isNativePlatform()
    : Capacitor.isNativePlatform();
  const fsApi = deps.Filesystem || Filesystem;
  const shareApi = deps.Share || Share;
  const nav = deps.navigator || (typeof navigator !== 'undefined' ? navigator : null);
  const ClipboardItemCtor = deps.ClipboardItem || (typeof ClipboardItem !== 'undefined' ? ClipboardItem : null);
  const downloadFn = deps.downloadFn || triggerPngDownload;

  // 1. Native Android/iOS via Capacitor Filesystem + Share
  if (isNative) {
    const base64Data = dataUrl.includes(',') ? dataUrl.split(',')[1] : dataUrl;
    const saved = await fsApi.writeFile({
      path: fileName,
      data: base64Data,
      directory: Directory.Cache
    });
    await shareApi.share({
      title,
      text,
      files: [saved.uri],
      dialogTitle: 'Share your wake streak'
    });
    return { method: 'capacitor', message: 'Streak image shared!' };
  }

  // 2. Mobile / modern browsers supporting Web Share API with files
  if (nav && typeof nav.share === 'function' && typeof File !== 'undefined') {
    const imageFile = new File([blob], fileName, { type: 'image/png' });
    const canShareFiles = typeof nav.canShare === 'function'
      ? nav.canShare({ files: [imageFile] })
      : false;

    if (canShareFiles) {
      await nav.share({
        title,
        text,
        files: [imageFile]
      });
      return { method: 'web-share', message: 'Streak image shared!' };
    }
  }

  // 3. Fallback: try copying PNG to clipboard, else download PNG, and ask user to attach it
  if (nav?.clipboard && typeof nav.clipboard.write === 'function' && ClipboardItemCtor) {
    try {
      await nav.clipboard.write([new ClipboardItemCtor({ 'image/png': blob })]);
      return {
        method: 'clipboard-image',
        message: 'PNG image copied! Paste or attach it to your post.'
      };
    } catch {
      // Fall through to downloading PNG
    }
  }

  downloadFn(dataUrl, fileName);
  return {
    method: 'download',
    message: 'PNG image downloaded — attach it to your post!'
  };
}
