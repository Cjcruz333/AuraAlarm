import React, { useState, useEffect } from 'react';
import { 
  Heart, 
  Upload, 
  ShieldCheck, 
  Bell, 
  MapPin, 
  CheckCircle2, 
  Send, 
  Link, 
  Clock, 
  Smartphone,
  Sparkles
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.jsx';
import { api } from '../services/api.js';
import { hasPremiumAccess } from '../utils/planAccess.js';
import { buildCompanionStatusUrl } from '../utils/siteUrl.js';
import { DEFAULT_LOVED_ONE_PHOTO, resizeImageToJpeg } from '../utils/imageResize.js';

export const LovedOnePeaceOfMind = ({ onRequestAuth, hasPremiumAccess: hasPremiumProp, onOpenUpgrade }) => {
  const { user, updateLovedOne, refreshUser } = useAuth();
  const hasPremium = hasPremiumProp !== undefined ? hasPremiumProp : hasPremiumAccess(user);
  const [name, setName] = useState('');
  const [relationship, setRelationship] = useState('Partner');
  const [photoUrl, setPhotoUrl] = useState('');
  const [phone, setPhone] = useState('');
  const [message, setMessage] = useState('');
  const [notifyOnWake, setNotifyOnWake] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [pings, setPings] = useState([]);
  const [partnerPings, setPartnerPings] = useState([]);
  const [duoStatus, setDuoStatus] = useState(null);
  const [inviteCode, setInviteCode] = useState('');
  const [acceptCodeInput, setAcceptCodeInput] = useState('');
  const [duoActionMsg, setDuoActionMsg] = useState('');
  const [duoActionErr, setDuoActionErr] = useState('');
  const [duoBusy, setDuoBusy] = useState(false);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoError, setPhotoError] = useState('');
  const [imgLoadFailed, setImgLoadFailed] = useState(false);

  useEffect(() => {
    if (user?.lovedOne) {
      setName(user.lovedOne.name || '');
      setRelationship(user.lovedOne.relationship || 'Partner');
      setPhotoUrl(user.lovedOne.photoUrl || '');
      setPhone(user.lovedOne.phone || '');
      setMessage(user.lovedOne.message || 'Rise and shine, my love! Today is yours.');
      setNotifyOnWake(user.lovedOne.notifyOnWake !== false);
    }
    if (user) {
      loadDuoState();
    } else {
      setDuoStatus(null);
      setPings([]);
      setPartnerPings([]);
    }
  }, [user?.id, hasPremium]);

  const loadDuoState = async () => {
    if (!user) return;
    try {
      const [statusRes, feedRes] = await Promise.all([
        api.getDuoStatus(),
        api.getDuoFeed()
      ]);
      setDuoStatus(statusRes);
      setPings(feedRes?.pings || []);
      setPartnerPings(feedRes?.partnerPings || []);
    } catch (err) {
      console.warn('Duo state fetch notice:', err);
    }
  };

  const handleCreateInvite = async () => {
    setDuoBusy(true);
    setDuoActionErr('');
    setDuoActionMsg('');
    try {
      const res = await api.createDuoInvite();
      setInviteCode(res.code || '');
      setDuoActionMsg('Single-use code created (expires in 24 hours).');
      await loadDuoState();
    } catch (err) {
      setDuoActionErr(err.message || 'Could not create Duo invite code.');
    } finally {
      setDuoBusy(false);
    }
  };

  const handleAcceptInvite = async (e) => {
    e.preventDefault();
    if (!acceptCodeInput.trim()) return;
    setDuoBusy(true);
    setDuoActionErr('');
    setDuoActionMsg('');
    try {
      const res = await api.acceptDuoInvite(acceptCodeInput.trim());
      setAcceptCodeInput('');
      setDuoActionMsg(res.message || 'Duo link connected!');
      await refreshUser?.();
      await loadDuoState();
    } catch (err) {
      setDuoActionErr(err.message || 'Could not accept invite code.');
    } finally {
      setDuoBusy(false);
    }
  };

  const handleUnlinkDuo = async () => {
    setDuoBusy(true);
    setDuoActionErr('');
    setDuoActionMsg('');
    try {
      const res = await api.unlinkDuo();
      setInviteCode('');
      setDuoActionMsg(res.message || 'Duo link removed.');
      await refreshUser?.();
      await loadDuoState();
    } catch (err) {
      setDuoActionErr(err.message || 'Could not unlink Duo.');
    } finally {
      setDuoBusy(false);
    }
  };

  const handleToggleDuoSharing = async () => {
    if (!duoStatus?.linked) return;
    setDuoBusy(true);
    setDuoActionErr('');
    setDuoActionMsg('');
    try {
      const res = await api.setDuoSharing(!duoStatus.sharingEnabled);
      setDuoActionMsg(res.message || 'Sharing updated.');
      await loadDuoState();
    } catch (err) {
      setDuoActionErr(err.message || 'Could not update sharing setting.');
    } finally {
      setDuoBusy(false);
    }
  };

  useEffect(() => {
    setImgLoadFailed(false);
  }, [photoUrl]);

  const handlePhotoUpload = async (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingPhoto(true);
    setPhotoError('');
    setImgLoadFailed(false);
    try {
      const resizedFile = await resizeImageToJpeg(file);
      const res = await api.uploadPhoto(resizedFile);
      setPhotoUrl(res.photoUrl);
    } catch (err) {
      console.error('Photo upload error:', err);
      setPhotoError(err.message || 'Photo upload failed. Please try a JPEG, PNG, or WebP image under 1 MB.');
    } finally {
      setUploadingPhoto(false);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setIsSaving(true);
    try {
      await updateLovedOne({
        name,
        relationship,
        photoUrl,
        phone,
        message,
        notifyOnWake,
        shareLocation: false
      });
      alert('❤️ Loved one companion profile updated successfully!');
    } catch (err) {
      console.error('Save error:', err);
    } finally {
      setIsSaving(false);
    }
  };

  const handleSendManualPing = async () => {
    try {
      await api.sendLovedOnePing({
        status: 'MANUAL_PEACE_OF_MIND_PING',
        message: `${user?.name || user?.username || 'Your partner'} checked in ("I'm safe") in the app.`
      });
      await loadDuoState();
      alert('Check-in saved (visible in the app only — no SMS or WhatsApp is sent).');
    } catch (err) {
      console.error('Ping error:', err);
    }
  };

  if (!user) {
    return (
      <div className="space-y-6 animate-fadeIn">
        <div className="app-card rounded-3xl glass-panel border border-slate-800 p-6 sm:p-8 text-center max-w-xl mx-auto">
          <div className="w-12 h-12 rounded-2xl bg-pink-500/15 border border-pink-500/30 text-pink-400 flex items-center justify-center mx-auto mb-4">
            <Heart className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2">Loved-One Greetings &amp; Aura Duo</h2>
          <p className="text-sm text-slate-300 mb-6">
            Sign in to sync loved-one greetings, wake photos, and in-app Duo partner check-ins.
          </p>
          <button
            type="button"
            onClick={() => onRequestAuth?.('Sign in to sync loved-one greetings and Duo check-ins.', 'register')}
            className="min-h-[48px] px-6 py-3 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-bold shadow-lg shadow-indigo-600/25 transition-colors"
          >
            Sign in / Create account
          </button>
        </div>
      </div>
    );
  }

  if (!hasPremium) {
    return (
      <div className="space-y-6 animate-fadeIn max-w-xl mx-auto">
        <div className="app-card rounded-3xl glass-panel border border-slate-800 p-6 sm:p-8 text-center">
          <div className="w-12 h-12 rounded-2xl bg-pink-500/15 border border-pink-500/30 text-pink-400 flex items-center justify-center mx-auto mb-4">
            <Heart className="w-6 h-6" />
          </div>
          <h2 className="text-xl font-bold text-white mb-2">Accept an Aura Duo Invite</h2>
          <p className="text-sm text-slate-300 mb-5">
            Have a single-use Duo code from your partner? Enter it below to link your accounts and share in-app wake-ups and check-ins.
          </p>
          <form onSubmit={handleAcceptInvite} className="flex flex-col sm:flex-row gap-2.5 mb-4">
            <input
              type="text"
              value={acceptCodeInput}
              onChange={(e) => setAcceptCodeInput(e.target.value.toUpperCase())}
              placeholder="Enter 8-character Duo code"
              className="flex-1 px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-sm text-white uppercase tracking-wider text-center"
            />
            <button
              type="submit"
              disabled={duoBusy || !acceptCodeInput.trim()}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-50 text-white text-xs font-bold"
            >
              {duoBusy ? 'Linking...' : 'Accept Invite'}
            </button>
          </form>
          {duoActionMsg && <p className="text-xs text-emerald-400 mb-3">{duoActionMsg}</p>}
          {duoActionErr && <p className="text-xs text-rose-400 mb-3">{duoActionErr}</p>}
          <button
            type="button"
            onClick={onOpenUpgrade}
            className="text-xs text-indigo-300 hover:underline font-semibold"
          >
            Or view Aura Pro plans
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-8 animate-fadeIn">
      
      {/* Banner */}
      <div className="rounded-3xl glass-panel border border-slate-800 p-6 sm:p-8 flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
        <div>
          <div className="flex items-center gap-2 mb-1.5">
            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider bg-pink-500/15 text-pink-400 border border-pink-500/30">
              Peace of Mind & Companion Care
            </span>
            <span className="text-xs text-slate-400 flex items-center gap-1">
              <ShieldCheck className="w-3.5 h-3.5 text-emerald-400" />
              Verified Safe Beacon
            </span>
          </div>
          <h2 className="text-2xl sm:text-3xl font-extrabold text-white">
            Loved One Alarm Screen & Location Sync
          </h2>
          <p className="text-xs sm:text-sm text-slate-300 max-w-xl mt-1">
            Wake up looking at the person who inspires you most. Keep each other reassured with automated morning wake pings and peace-of-mind safety updates.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleSendManualPing}
            className="flex items-center gap-2 px-4 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold transition-all shadow-lg shadow-pink-600/30 active:scale-95"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send "I'm Safe" Ping</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-8">
        
        {/* Left 2 Cols: Customization Settings */}
        <form onSubmit={handleSaveSettings} className="lg:col-span-2 rounded-3xl glass-card border border-slate-800 p-6 sm:p-8 space-y-6">
          <h3 className="text-lg font-bold text-white flex items-center gap-2 pb-3 border-b border-slate-800">
            <Heart className="w-5 h-5 text-pink-400" />
            <span>Customize Loved One Alarm Experience</span>
          </h3>

          {/* Photo Upload & Preview */}
          <div className="flex flex-col sm:flex-row items-center gap-6 p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
            <div className="relative group">
              <div className="w-32 h-32 rounded-2xl overflow-hidden border-2 border-slate-700 bg-slate-950 shadow-lg">
                {photoUrl ? (
                  <img
                    src={imgLoadFailed ? DEFAULT_LOVED_ONE_PHOTO : api.resolveAssetUrl(photoUrl)}
                    alt="Loved One"
                    onError={() => setImgLoadFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-slate-600">
                    <Heart className="w-10 h-10" />
                  </div>
                )}
              </div>
            </div>

            <div className="flex-1 space-y-2 text-center sm:text-left">
              <span className="text-xs font-semibold uppercase tracking-wider text-slate-400 block">
                Alarm Ringing Screen Portrait
              </span>
              <p className="text-xs text-slate-400">
                This photo will be displayed prominently with soft morning ambient lighting when your alarm rings.
              </p>
              {photoError && (
                <p role="alert" className="text-xs text-rose-300 font-medium">
                  {photoError}
                </p>
              )}

              <div className="flex flex-wrap gap-2 pt-2 justify-center sm:justify-start">
                <label className="cursor-pointer px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors">
                  <Upload className="w-3.5 h-3.5" />
                  <span>{uploadingPhoto ? 'Uploading...' : 'Upload Portrait Photo'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handlePhotoUpload}
                    className="hidden"
                  />
                </label>

                <button
                  type="button"
                  onClick={() => setPhotoUrl('https://images.unsplash.com/photo-1494790108377-be9c29b29330?w=600&auto=format&fit=crop&q=80')}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                >
                  Preset 1
                </button>
                <button
                  type="button"
                  onClick={() => setPhotoUrl('https://images.unsplash.com/photo-1534528741775-53994a69daeb?w=600&auto=format&fit=crop&q=80')}
                  className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs text-slate-300"
                >
                  Preset 2
                </button>
              </div>
            </div>
          </div>

          {/* Form Fields */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
                Loved One's Name
              </label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Sarah"
                className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-pink-500"
              />
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
                Relationship
              </label>
              <select
                value={relationship}
                onChange={(e) => setRelationship(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-slate-200"
              >
                <option value="Partner">Partner / Spouse</option>
                <option value="Parent">Parent</option>
                <option value="Child">Child</option>
                <option value="Best Friend">Best Friend</option>
                <option value="Inspiration">Daily Inspiration</option>
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
              Custom Morning Wake Greeting Note
            </label>
            <input
              type="text"
              value={message}
              onChange={(e) => setMessage(e.target.value)}
              placeholder="e.g. Rise and shine, my love! Today is yours."
              className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>

          <div>
            <label className="block text-xs font-semibold text-slate-400 uppercase tracking-wider mb-1">
              Contact Phone (optional &mdash; saved for reference only; no SMS or WhatsApp is sent)
            </label>
            <input
              type="text"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="+1 (555) 382-9102"
              className="w-full px-3.5 py-2.5 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white placeholder-slate-500 focus:outline-none focus:ring-2 focus:ring-pink-500"
            />
          </div>

          {/* Checkboxes */}
          <div className="space-y-3 pt-2">
            <label className="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={notifyOnWake}
                onChange={(e) => setNotifyOnWake(e.target.checked)}
                className="rounded text-pink-600 focus:ring-pink-500 h-4 w-4 bg-slate-900 border-slate-700"
              />
              <span>Log an in-app wake check-in when an alarm is dismissed (visible in app only)</span>
            </label>
          </div>

          {/* Submit button */}
          <div className="pt-4 border-t border-slate-800 flex justify-end">
            <button
              type="submit"
              disabled={isSaving}
              className="flex items-center gap-2 px-6 py-2.5 rounded-xl bg-pink-600 hover:bg-pink-500 text-white text-xs font-bold transition-all shadow-md shadow-pink-600/30 active:scale-95"
            >
              <Sparkles className="w-4 h-4 text-amber-300" />
              <span>{isSaving ? 'Saving...' : 'Save Loved One Configuration'}</span>
            </button>
          </div>
        </form>

        {/* Right Col: Aura Duo Partner Link & In-App Check-In Feed */}
        <div className="space-y-6">
          
          {/* Aura Duo Partner Link */}
          <div className="rounded-3xl glass-card border border-slate-800 p-6 space-y-3">
            <div className="flex items-center gap-2 text-indigo-400">
              <Link className="w-4 h-4" />
              <h4 className="text-sm font-bold text-white">Aura Duo Partner Link (In-App Only)</h4>
            </div>

            {duoStatus?.linked ? (
              <div className="space-y-3 text-xs">
                <div className="space-y-0.5">
                  <p className="text-emerald-300 font-semibold">
                    Linked with {duoStatus.partner?.name || 'your partner'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    {duoStatus.role === 'owner'
                      ? 'Your plan: Duo plan owner'
                      : (duoStatus.ownerPlanActive
                          ? 'Your access: Included via partner’s Duo plan'
                          : 'Partner’s Duo plan is inactive')}
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={duoBusy}
                    onClick={handleToggleDuoSharing}
                    className="px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-semibold"
                  >
                    {duoStatus.sharingEnabled ? 'Turn sharing OFF' : 'Turn sharing ON'}
                  </button>
                  <button
                    type="button"
                    disabled={duoBusy}
                    onClick={handleUnlinkDuo}
                    className="px-3.5 py-2 rounded-xl bg-rose-950/60 hover:bg-rose-900/60 border border-rose-500/30 text-rose-200 font-semibold"
                  >
                    Unlink Partner
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-3 text-xs">
                {duoStatus?.canInvite && (
                  <div className="space-y-2">
                    <button
                      type="button"
                      disabled={duoBusy}
                      onClick={handleCreateInvite}
                      className="w-full py-2.5 px-4 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold"
                    >
                      Generate Single-Use Duo Invite Code
                    </button>
                    {inviteCode && (
                      <div className="p-3 rounded-xl bg-slate-900 border border-indigo-500/40 text-center">
                        <p className="text-[11px] text-slate-400">Share this single-use code with your partner:</p>
                        <p className="text-lg font-mono font-extrabold text-amber-300 tracking-widest mt-1">{inviteCode}</p>
                      </div>
                    )}
                  </div>
                )}

                <form onSubmit={handleAcceptInvite} className="flex gap-2">
                  <input
                    type="text"
                    value={acceptCodeInput}
                    onChange={(e) => setAcceptCodeInput(e.target.value.toUpperCase())}
                    placeholder="Enter partner's Duo code"
                    className="flex-1 px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-xs text-white uppercase"
                  />
                  <button
                    type="submit"
                    disabled={duoBusy || !acceptCodeInput.trim()}
                    className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-white font-bold"
                  >
                    Accept
                  </button>
                </form>
              </div>
            )}

            {duoActionMsg && <p className="text-xs text-emerald-400">{duoActionMsg}</p>}
            {duoActionErr && <p className="text-xs text-rose-400">{duoActionErr}</p>}
          </div>

          {/* Partner Wake-Ups & Check-Ins */}
          {duoStatus?.linked && (
            <div className="rounded-3xl glass-card border border-slate-800 p-6">
              <div className="flex items-center justify-between mb-3">
                <h4 className="text-sm font-bold text-white">
                  Partner Updates ({duoStatus.partner?.name || 'Partner'})
                </h4>
                <span className="text-[10px] text-slate-400">
                  {duoStatus.partnerSharingEnabled ? 'Sharing ON' : 'Sharing OFF'}
                </span>
              </div>
              <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
                {!duoStatus.partnerSharingEnabled ? (
                  <p className="text-xs text-slate-400">Your partner has sharing turned off right now.</p>
                ) : partnerPings.length === 0 ? (
                  <p className="text-xs text-slate-400">No wake-ups or check-ins from your partner yet.</p>
                ) : (
                  partnerPings.map((p) => (
                    <div key={p.id} className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-xs space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-semibold text-emerald-400">Wake / Check-in</span>
                        <span className="text-[10px] text-slate-500">
                          {new Date(p.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                        </span>
                      </div>
                      <p className="text-slate-300">{p.message}</p>
                    </div>
                  ))
                )}
              </div>
            </div>
          )}

          {/* History of Check-ins */}
          <div className="rounded-3xl glass-card border border-slate-800 p-6">
            <div className="flex items-center justify-between mb-4">
              <h4 className="text-sm font-bold text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-400" />
                <span>Recent Peace-of-Mind Pings</span>
              </h4>
              <span className="text-[10px] text-emerald-400 font-mono">Live Sync</span>
            </div>

            <div className="space-y-3 max-h-80 overflow-y-auto pr-1">
              {pings.length === 0 ? (
                <p className="text-xs text-slate-500">No pings logged yet. Dismiss an alarm to generate one!</p>
              ) : (
                pings.map((p) => (
                  <div key={p.id} className="p-3 rounded-xl bg-slate-900/60 border border-slate-800 text-xs space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="font-semibold text-emerald-400 flex items-center gap-1">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Awake & Safe
                      </span>
                      <span className="text-[10px] text-slate-500">
                        {new Date(p.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-slate-300 font-medium">{p.message}</p>
                    {(p.location || p.batteryLevel) && (
                      <div className="flex items-center gap-2 text-[10px] text-slate-400 pt-1">
                        {p.location && (
                          <span className="flex items-center gap-1">
                            <MapPin className="w-3 h-3 text-indigo-400" />
                            {p.location}
                          </span>
                        )}
                        {p.batteryLevel && (
                          <span>{p.location ? '• ' : ''}Battery: {p.batteryLevel}</span>
                        )}
                      </div>
                    )}
                    <p className="text-[10px] text-slate-500 pt-0.5">Visible in the app only</p>
                  </div>
                ))
              )}
            </div>
          </div>

        </div>

      </div>

    </div>
  );
};
