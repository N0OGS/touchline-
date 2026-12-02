import React, { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { CoachProfile } from '../../types/coach';
import { SyncStatus } from '../../services/syncService';
import { sharedProfileService } from '../../services/sharedProfileService';
import { storageService } from '../../services/storage';
import { TouchlineLogo } from '../common/TouchlineLogo';
import {
  X,
  User,
  Moon,
  Sun,
  Smartphone,
  Cloud,
  RefreshCw,
  Sparkles,
  ShieldCheck,
  CheckCircle2,
  AlertCircle,
  RotateCcw,
  Vibrate,
  Download,
  Users,
  Plus,
  UserPlus,
  Database,
  ArrowRightLeft,
  Trash2,
  LogIn,
  LogOut,
} from 'lucide-react';
import { isHapticEnabled, setHapticEnabled, triggerHaptic } from '../../utils/haptics';
import {
  AuthClientState,
  getAuthState,
  signInWithGoogle,
  signOutGoogle,
  subscribeAuth,
} from '../../lib/authClient';

export type DeviceFrameMode = 'none' | 'iphone14promax' | 'android';

interface ProfileDrawerProps {
  isOpen: boolean;
  onClose: () => void;
  coachProfile: CoachProfile;
  onSaveProfile: (profile: CoachProfile) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  deviceFrameMode: DeviceFrameMode;
  onSetDeviceFrameMode: (mode: DeviceFrameMode) => void;
  androidFrameMode?: boolean;
  onToggleAndroidFrame?: () => void;
  syncStatus: SyncStatus;
  onTriggerSync: () => void;
  onReopenOnboarding: () => void;
  onCreateNewProfile?: () => void;
  onResetData: () => void;
  onOpenDownloadModal: () => void;
  onOpenSharedProfile?: () => void;
  onSwitchCoachDatabase?: (coachId: string) => void;
  onDeleteCoachDatabase?: (coachId: string) => void;
  onReplayLaunchIntro?: () => void;
}


export const ProfileDrawer: React.FC<ProfileDrawerProps> = ({
  isOpen,
  onClose,
  coachProfile,
  onSaveProfile,
  theme,
  onToggleTheme,
  deviceFrameMode,
  onSetDeviceFrameMode,
  androidFrameMode,
  onToggleAndroidFrame,
  syncStatus,
  onTriggerSync,
  onReopenOnboarding,
  onCreateNewProfile,
  onResetData,
  onOpenDownloadModal,
  onOpenSharedProfile,
  onSwitchCoachDatabase,
  onDeleteCoachDatabase,
  onReplayLaunchIntro,
}) => {
  const [isEditing, setIsEditing] = useState(false);
  const [profileDraft, setProfileDraft] = useState<CoachProfile>(coachProfile);
  const [hapticsOn, setHapticsOn] = useState<boolean>(isHapticEnabled());
  const [onlineCoaches, setOnlineCoaches] = useState<Array<any>>([]);
  const [isSyncingOnlineDb, setIsSyncingOnlineDb] = useState(false);
  const [onlineDbFeedback, setOnlineDbFeedback] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [isDeletingProfile, setIsDeletingProfile] = useState<string | null>(null);
  const [authState, setAuthState] = useState<AuthClientState>(() => getAuthState());

  useEffect(() => {
    return subscribeAuth(setAuthState);
  }, []);

  const fetchOnlineCoaches = async () => {
    try {
      const list = await storageService.listOnlineCoachDatabases();
      setOnlineCoaches(list);
    } catch {
      // offline
    }
  };

  useEffect(() => {
    if (isOpen) {
      fetchOnlineCoaches();
      setProfileDraft(coachProfile);
      setConfirmDeleteId(null);
    }
  }, [isOpen, coachProfile, authState.user]);

  const handleManualOnlineSync = async () => {
    setIsSyncingOnlineDb(true);
    triggerHaptic('medium');
    const res = await storageService.syncCoachDatabaseOnline();
    setIsSyncingOnlineDb(false);
    if (res.success) {
      triggerHaptic('success');
      setOnlineDbFeedback(`Saved to Online Database (v${res.version})`);
      fetchOnlineCoaches();
      setTimeout(() => setOnlineDbFeedback(null), 3000);
    } else {
      triggerHaptic('warning');
      setOnlineDbFeedback(res.error || 'Sync queued for reconnection');
      setTimeout(() => setOnlineDbFeedback(null), 3500);
    }
  };

  const handleSwitchCoach = async (targetCoachId: string) => {
    triggerHaptic('medium');
    const res = await storageService.loadCoachDatabaseOnline(targetCoachId);
    if (res.success) {
      triggerHaptic('success');
      if (onSwitchCoachDatabase) {
        onSwitchCoachDatabase(targetCoachId);
      }
      onClose();
    } else {
      triggerHaptic('warning');
      setOnlineDbFeedback(res.error || 'Failed to switch coach profile');
      setTimeout(() => setOnlineDbFeedback(null), 3500);
    }
  };

  const handleDeleteCoach = async (targetCoachId: string, isCurrent: boolean) => {
    setIsDeletingProfile(targetCoachId);
    triggerHaptic('warning');
    const res = await storageService.deleteCoachProfile(targetCoachId);
    setIsDeletingProfile(null);
    setConfirmDeleteId(null);

    if (res.success) {
      triggerHaptic('success');
      setOnlineDbFeedback(
        isCurrent
          ? 'Active coach profile deleted and squad data reset.'
          : 'Coach profile deleted from online database.'
      );
      await fetchOnlineCoaches();
      if (isCurrent && onDeleteCoachDatabase) {
        onDeleteCoachDatabase(targetCoachId);
      }
      setTimeout(() => setOnlineDbFeedback(null), 3500);
    } else {
      triggerHaptic('warning');
      setOnlineDbFeedback(res.error || 'Failed to delete coach profile');
      setTimeout(() => setOnlineDbFeedback(null), 3500);
    }
  };

  const handleToggleHaptics = () => {
    const next = !hapticsOn;
    setHapticsOn(next);
    setHapticEnabled(next);
    if (next) {
      triggerHaptic('success');
    }
  };

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveProfile(profileDraft);
    setIsEditing(false);
  };

  return (
    <AnimatePresence>
      {isOpen && (
        <div className="fixed inset-0 z-50 overflow-hidden">
          {/* Backdrop */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            onClick={onClose}
            className="absolute inset-0 bg-black/60 backdrop-blur-xs"
          />

          {/* Side Panel sliding in from right */}
          <div className="absolute inset-y-0 right-0 max-w-full flex pl-10 pointer-events-none">
            <motion.div
              initial={{ x: '100%' }}
              animate={{ x: 0 }}
              exit={{ x: '100%' }}
              transition={{ type: 'spring', stiffness: 300, damping: 30 }}
              className="w-screen max-w-md bg-white dark:bg-neutral-950 border-l border-neutral-200 dark:border-neutral-800 text-black dark:text-white flex flex-col shadow-2xl pointer-events-auto"
            >
              {/* Panel Header */}
              <div className="p-5 pt-[max(calc(env(safe-area-inset-top,0px)+0.65rem),1.5rem)] border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between">
                <TouchlineLogo size={36} showText subtitle="Settings & Cloud" />
                <motion.button
                  whileTap={{ scale: 0.90 }}
                  onClick={onClose}
                  aria-label="Close Settings Drawer"
                  className="p-2 rounded-xl text-neutral-500 hover:text-black dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </motion.button>
              </div>

              {/* Panel Body */}
              <div className="flex-1 overflow-y-auto p-5 pb-[max(env(safe-area-inset-bottom),2.5rem)] space-y-6">
            {/* Google Cloud Account Card (Non-blocking offline-first auth) */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-neutral-500" />
                  Cloud Account
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-neutral-200 dark:bg-neutral-800 font-bold text-black dark:text-white">
                  {authState.user ? 'Signed In' : 'Device Offline Mode'}
                </span>
              </div>

              {authState.user ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between gap-2 p-2.5 bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl">
                    <div className="min-w-0">
                      <div className="text-xs font-black text-black dark:text-white truncate">
                        {authState.user.displayName || coachProfile.name}
                      </div>
                      <div className="text-[11px] font-mono text-neutral-500 truncate">
                        {authState.user.email || 'Authenticated'}
                      </div>
                    </div>
                    <CheckCircle2 className="w-4 h-4 text-black dark:text-white shrink-0" />
                  </div>
                  <button
                    type="button"
                    onClick={() => void signOutGoogle()}
                    className="w-full py-2 px-3 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer text-black dark:text-white"
                  >
                    <LogOut className="w-3.5 h-3.5" /> Sign Out
                  </button>
                </div>
              ) : (
                <div className="space-y-2.5">
                  <p className="text-xs text-neutral-500">
                    Offline pitch-side edits remain saved on this device and sync once signed in.
                  </p>
                  {syncStatus.queuedCount > 0 && (
                    <div className="px-2.5 py-1.5 bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-lg text-[11px] font-mono font-bold text-black dark:text-white">
                      {syncStatus.queuedCount} queued local {syncStatus.queuedCount === 1 ? 'change' : 'changes'} ready to sync
                    </div>
                  )}
                  {authState.error && (
                    <div className="p-2 bg-neutral-200 dark:bg-neutral-800 rounded-lg text-[11px] text-black dark:text-white font-semibold">
                      {authState.error}
                    </div>
                  )}
                  <motion.button
                    whileTap={{ scale: 0.96 }}
                    type="button"
                    onClick={() => void signInWithGoogle()}
                    disabled={authState.isSigningIn || !syncStatus.isOnline}
                    className="w-full py-2.5 px-3 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    {authState.isSigningIn
                      ? 'Signing in...'
                      : authState.error
                      ? 'Retry Sign-In with Google'
                      : !syncStatus.isOnline
                      ? 'Connect Online to Sign In'
                      : 'Sign in with Google'}
                  </motion.button>
                </div>
              )}
            </div>

            {/* Coach Profile Card */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl">
              <div className="flex items-center justify-between mb-3">
                <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                  <User className="w-4 h-4 text-neutral-500" />
                  Coach Profile
                </span>
                <button
                  onClick={() => setIsEditing(!isEditing)}
                  className="text-xs font-bold uppercase text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white cursor-pointer"
                >
                  {isEditing ? 'Cancel' : 'Edit'}
                </button>
              </div>

              {isEditing ? (
                <form onSubmit={handleSave} className="space-y-3">
                  <div>
                    <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-0.5">Name</label>
                    <input
                      type="text"
                      value={profileDraft.name}
                      onChange={(e) => setProfileDraft({ ...profileDraft, name: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-0.5">Club / Organization</label>
                    <input
                      type="text"
                      value={profileDraft.club}
                      onChange={(e) => setProfileDraft({ ...profileDraft, club: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-bold"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-0.5">License Level</label>
                    <input
                      type="text"
                      value={profileDraft.licenseLevel}
                      onChange={(e) => setProfileDraft({ ...profileDraft, licenseLevel: e.target.value })}
                      className="w-full px-2.5 py-1.5 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-bold"
                    />
                  </div>
                  <button
                    type="submit"
                    className="w-full py-2 bg-black dark:bg-white text-white dark:text-black rounded-lg text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Save Changes
                  </button>
                </form>
              ) : (
                <div className="space-y-1.5 text-xs">
                  <div className="font-black text-sm text-black dark:text-white">{coachProfile.name}</div>
                  <div className="text-neutral-500">{coachProfile.role} • {coachProfile.club}</div>
                  <div className="text-neutral-400 font-mono text-[11px]">{coachProfile.licenseLevel}</div>
                </div>
              )}
            </div>

            {/* Shared Coaching Staff Card */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                  <Users className="w-4 h-4 text-neutral-500" />
                  Shared Team Profile & Staff
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-neutral-200 dark:bg-neutral-800 font-bold">
                  Multi-Coach Sync
                </span>
              </div>
              <p className="text-xs text-neutral-500">
                Share this squad with assistant coaches, fitness trainers, and physios. Changes made from either side sync in real time.
              </p>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    onClose();
                    onOpenSharedProfile?.();
                  }}
                  className="py-2 px-3 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer shadow-xs"
                >
                  <Users className="w-3.5 h-3.5" /> Manage Staff
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.96 }}
                  onClick={() => {
                    onClose();
                    onOpenSharedProfile?.();
                  }}
                  className="py-2 px-3 bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer hover:bg-neutral-300 dark:hover:bg-neutral-700"
                >
                  <UserPlus className="w-3.5 h-3.5" /> + Add Staff
                </motion.button>
              </div>
            </div>

            {/* Unified Cloud Multi-Coach Squad Database */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                  <Database className="w-4 h-4 text-neutral-500" />
                  Unified Cloud Squad DB
                </span>
                <span className="flex items-center gap-1.5 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200">
                  <span className="w-1.5 h-1.5 rounded-full bg-black dark:bg-white" />
                  Cloud • Shared
                </span>
              </div>

              <p className="text-xs text-neutral-500">
                Players, coaching staff, sessions, per-player attendance, and drill attempts sync conflict-free across all coaches sharing code <strong className="font-mono text-black dark:text-white">{coachProfile.shareCode || 'TL-8492'}</strong> (signed in as <strong>{coachProfile.name}</strong>).
              </p>

              <div className="p-3 bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 rounded-xl space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Squad ID:</span>
                  <span className="font-mono text-[10px] font-bold text-black dark:text-white truncate max-w-[190px]">
                    {coachProfile.squadId || sharedProfileService.getState().profile?.id || 'profile_cdbs_touchline'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Assigned Squad:</span>
                  <span className="font-semibold text-black dark:text-white">
                    {coachProfile.activeTeam} • {coachProfile.club}
                  </span>
                </div>
                {coachProfile.updatedAt && (
                  <div className="flex justify-between">
                    <span className="text-neutral-500">Last Profile Update:</span>
                    <span className="font-mono text-[10px] text-neutral-500">
                      {new Date(coachProfile.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
                    </span>
                  </div>
                )}
              </div>

              {onlineDbFeedback && (
                <div className="p-2.5 bg-black text-white dark:bg-white dark:text-black rounded-xl text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 shrink-0" />
                  <span>{onlineDbFeedback}</span>
                </div>
              )}

              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={handleManualOnlineSync}
                disabled={isSyncingOnlineDb}
                className="w-full py-2 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-xs disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isSyncingOnlineDb ? 'animate-spin' : ''}`} />
                {isSyncingOnlineDb ? 'Saving to Online Database...' : 'Save Squad & Data to Online Database'}
              </motion.button>

              {/* Other Coach Profiles Available in Online Database */}
              {onlineCoaches.length > 0 && (
                <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 block">
                    Saved Online Coach Profiles ({onlineCoaches.length})
                  </span>
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {onlineCoaches.map((c) => {
                      const isCurrent = (coachProfile.id && c.coachId === coachProfile.id) || c.name === coachProfile.name;
                      const isConfirming = confirmDeleteId === c.coachId;
                      return (
                        <div
                          key={c.coachId}
                          className={`p-2 rounded-xl border flex items-center justify-between text-xs transition-colors ${
                            isCurrent
                              ? 'bg-neutral-100 dark:bg-neutral-800 border-neutral-400 dark:border-neutral-600'
                              : 'bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800'
                          }`}
                        >
                          <div className="min-w-0 pr-2 flex-1">
                            <div className="font-bold truncate text-black dark:text-white flex items-center gap-1.5">
                              {c.name}
                              {isCurrent && (
                                <span className="text-[9px] px-1.5 py-0.2 rounded bg-black dark:bg-white text-white dark:text-black font-black uppercase">
                                  Current
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-neutral-500 truncate">
                              {c.club} • {c.playerCount} players • {c.sessionCount} sessions
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            {!isCurrent && !isConfirming && (
                              <button
                                type="button"
                                onClick={() => handleSwitchCoach(c.coachId)}
                                className="px-2.5 py-1 bg-black dark:bg-white text-white dark:text-black text-[10px] font-bold uppercase rounded-lg flex items-center gap-1 cursor-pointer hover:opacity-90"
                              >
                                <ArrowRightLeft className="w-3 h-3" /> Switch
                              </button>
                            )}

                            {isConfirming ? (
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  onClick={() => handleDeleteCoach(c.coachId, isCurrent)}
                                  disabled={isDeletingProfile === c.coachId}
                                  className="px-2 py-1 bg-black dark:bg-white text-white dark:text-black text-[10px] font-black uppercase rounded-lg border border-neutral-400 cursor-pointer hover:opacity-90 disabled:opacity-50 flex items-center gap-1"
                                >
                                  {isDeletingProfile === c.coachId ? (
                                    <RefreshCw className="w-3 h-3 animate-spin" />
                                  ) : (
                                    'Confirm'
                                  )}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteId(null)}
                                  className="p-1 rounded-lg border border-neutral-300 dark:border-neutral-700 text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                                  title="Cancel"
                                >
                                  <X className="w-3 h-3" />
                                </button>
                              </div>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic('light');
                                  setConfirmDeleteId(c.coachId);
                                }}
                                title={isCurrent ? 'Delete current profile' : 'Delete profile from database'}
                                aria-label={`Delete profile ${c.name}`}
                                className="p-1.5 rounded-lg border border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600 text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer transition-colors"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Dedicated Option to Delete / Reset Current Coach Profile & Squad */}
              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800">
                {confirmDeleteId === 'current_profile' ? (
                  <div className="p-2.5 bg-neutral-100 dark:bg-neutral-800/80 rounded-xl border border-neutral-300 dark:border-neutral-700 space-y-2 text-xs">
                    <p className="font-semibold text-black dark:text-white">
                      Delete current coach profile & clear squad data from this device?
                    </p>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          handleDeleteCoach(
                            coachProfile.id ||
                              `coach_${coachProfile.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}`,
                            true
                          )
                        }
                        disabled={isDeletingProfile !== null}
                        className="flex-1 py-1.5 px-3 bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase rounded-lg cursor-pointer hover:opacity-90 disabled:opacity-50 flex items-center justify-center gap-1.5"
                      >
                        {isDeletingProfile !== null ? (
                          <RefreshCw className="w-3 h-3 animate-spin" />
                        ) : (
                          'Confirm Delete'
                        )}
                      </button>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(null)}
                        className="py-1.5 px-3 border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 text-xs font-bold rounded-lg cursor-pointer hover:text-black dark:hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      setConfirmDeleteId('current_profile');
                    }}
                    className="w-full py-2 px-3 border border-neutral-300 dark:border-neutral-800 hover:border-neutral-400 dark:hover:border-neutral-600 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 cursor-pointer text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white transition-colors"
                  >
                    <Trash2 className="w-3.5 h-3.5" /> Delete Active Profile & Squad
                  </button>
                )}
              </div>
            </div>


            {/* Application Theme & Mobile Viewport Options */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
              <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white block">
                Display & Viewport
              </span>

              {/* Theme Toggle (Strict Black, White, and Grayscale) */}
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                  {theme === 'dark' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
                  Theme ({theme === 'dark' ? 'Dark Mode' : 'Light Mode'})
                </span>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={onToggleTheme}
                  className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-bold uppercase tracking-wider bg-white dark:bg-neutral-950 cursor-pointer"
                >
                  Switch to {theme === 'dark' ? 'Light' : 'Dark'}
                </motion.button>
              </div>

              {/* Device Frame Simulator (Apple iPhone 14 Pro Max & Android) */}
              <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                    <Smartphone className="w-4 h-4" />
                    Device View Simulator
                  </span>
                  <span className="text-[10px] font-mono text-neutral-500 uppercase">
                    {deviceFrameMode === 'iphone14promax'
                      ? 'iPhone 14 Pro Max'
                      : deviceFrameMode === 'android'
                      ? 'Android 14'
                      : 'Responsive'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5 p-1 bg-white dark:bg-neutral-950 rounded-xl border border-neutral-200 dark:border-neutral-800">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onSetDeviceFrameMode('none');
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      deviceFrameMode === 'none'
                        ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                        : 'text-neutral-500 hover:text-black dark:hover:text-white'
                    }`}
                  >
                    Full View
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onSetDeviceFrameMode('iphone14promax');
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      deviceFrameMode === 'iphone14promax'
                        ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                        : 'text-neutral-500 hover:text-black dark:hover:text-white'
                    }`}
                  >
                    iPhone 14 Pro
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onSetDeviceFrameMode('android');
                    }}
                    className={`py-1.5 px-2 rounded-lg text-[10px] font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      deviceFrameMode === 'android'
                        ? 'bg-black text-white dark:bg-white dark:text-black shadow-xs'
                        : 'text-neutral-500 hover:text-black dark:hover:text-white'
                    }`}
                  >
                    Android
                  </button>
                </div>
              </div>

              {/* Native Physical Haptic Feedback Toggle */}
              <div className="flex items-center justify-between pt-2 border-t border-neutral-200 dark:border-neutral-800">
                <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                  <Vibrate className="w-4 h-4" />
                  Haptic Feedback (Android)
                </span>
                <motion.button
                  whileTap={{ scale: 0.95 }}
                  onClick={handleToggleHaptics}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-bold uppercase tracking-wider cursor-pointer ${
                    hapticsOn
                      ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                      : 'bg-white dark:bg-neutral-950 border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-400'
                  }`}
                >
                  {hapticsOn ? 'Enabled' : 'Disabled'}
                </motion.button>
              </div>

              {onReplayLaunchIntro && (
                <div className="flex items-center justify-between pt-2 border-t border-neutral-200 dark:border-neutral-800">
                  <span className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 flex items-center gap-2">
                    <Sparkles className="w-4 h-4" />
                    Launch Animation
                  </span>
                  <motion.button
                    whileTap={{ scale: 0.95 }}
                    type="button"
                    onClick={() => {
                      triggerHaptic('light');
                      onClose();
                      onReplayLaunchIntro();
                    }}
                    className="px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 text-xs font-bold uppercase tracking-wider bg-white dark:bg-neutral-950 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition-colors cursor-pointer"
                  >
                    Replay Intro
                  </motion.button>
                </div>
              )}
            </div>

            {/* Cloud & WebSocket Real-Time Outbox */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                  <Cloud className="w-4 h-4 text-neutral-500" />
                  Cloud & Live Room Sync
                </span>
                <span className="flex items-center gap-1 text-[11px] font-bold text-neutral-600 dark:text-neutral-300">
                  {syncStatus.wsConnected ? (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-black dark:text-white" /> Live Room
                    </>
                  ) : syncStatus.authRequired ? (
                    <>
                      <AlertCircle className="w-3 h-3 text-neutral-500" /> Sign-In Required
                    </>
                  ) : syncStatus.isOnline ? (
                    <>
                      <CheckCircle2 className="w-3 h-3 text-neutral-500" /> Cloud Ready
                    </>
                  ) : (
                    <>
                      <AlertCircle className="w-3 h-3 text-neutral-500" /> Pitch-side Offline
                    </>
                  )}
                </span>
              </div>

              <div className="space-y-1 text-xs">
                <div className="flex justify-between">
                  <span className="text-neutral-500">Sync Engine:</span>
                  <span className="font-mono text-[10px] font-semibold text-black dark:text-white">
                    Cloud Queue + Live Room
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Squad Cursor:</span>
                  <span className="font-mono font-bold text-black dark:text-white">
                    Seq #{syncStatus.serverSeq}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-neutral-500">Outbox Queue:</span>
                  <span className="font-mono font-bold text-black dark:text-white">
                    {syncStatus.queuedCount} items waiting
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={async () => {
                    triggerHaptic('medium');
                    await sharedProfileService.pullAndReconcile();
                    setOnlineDbFeedback('Pulled & merged latest squad state');
                    setTimeout(() => setOnlineDbFeedback(null), 2500);
                  }}
                  className="py-2 px-2.5 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 hover:border-black dark:hover:border-white text-black dark:text-white rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Pull Latest
                </motion.button>

                <motion.button
                  whileTap={{ scale: 0.96 }}
                  type="button"
                  onClick={onTriggerSync}
                  disabled={syncStatus.isSyncing}
                  className="py-2 px-2.5 bg-neutral-200 dark:bg-neutral-800 hover:bg-neutral-300 dark:hover:bg-neutral-700 text-black dark:text-white rounded-xl text-[11px] font-bold uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncStatus.isSyncing ? 'animate-spin' : ''}`} />
                  {syncStatus.isSyncing ? 'Syncing...' : 'Flush Outbox'}
                </motion.button>
              </div>
            </div>

            {/* Mobile Delivery & App Specs (iOS & Android) */}
            <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2 text-xs">
              <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                <ShieldCheck className="w-4 h-4 text-neutral-500" />
                Mobile App Delivery (iOS & Android)
              </span>
              <div className="flex justify-between text-neutral-500">
                <span>Supported Platforms:</span>
                <span className="font-semibold text-black dark:text-white">Apple iOS & Android</span>
              </div>
              <div className="flex justify-between text-neutral-500">
                <span>Application ID:</span>
                <span className="font-mono text-black dark:text-white font-bold">com.touchlinecoach.app</span>
              </div>
              <div className="flex justify-between text-neutral-500">
                <span>Deep Link URI:</span>
                <span className="font-mono text-[11px] text-neutral-600 dark:text-neutral-400">touchlinecoach://auth/callback</span>
              </div>
              <div className="flex justify-between text-neutral-500">
                <span>Installation Type:</span>
                <span className="font-mono text-black dark:text-white">Standalone PWA / WebAPK</span>
              </div>

              <motion.button
                whileTap={{ scale: 0.96 }}
                onClick={() => {
                  onClose();
                  onOpenDownloadModal();
                }}
                className="w-full mt-2 py-2.5 px-3 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-sm"
              >
                <Download className="w-4 h-4" /> Open Phone Install & APK Hub
              </motion.button>
            </div>

            {/* System Actions */}
            <div className="space-y-2 pt-2">
              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  onClose();
                  if (onCreateNewProfile) {
                    onCreateNewProfile();
                  } else {
                    onReopenOnboarding();
                  }
                }}
                className="w-full py-2.5 px-4 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer shadow-sm hover:opacity-90"
              >
                <Plus className="w-4 h-4" /> Create New Coach Profile & Squad
              </motion.button>

              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={() => {
                  onClose();
                  onReopenOnboarding();
                }}
                className="w-full py-2.5 px-4 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 hover:border-neutral-400 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer text-black dark:text-white"
              >
                <Sparkles className="w-4 h-4" /> Re-launch Setup Wizard
              </motion.button>

              <motion.button
                whileTap={{ scale: 0.97 }}
                onClick={onResetData}
                className="w-full py-2.5 px-4 bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 hover:border-neutral-400 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center justify-center gap-2 cursor-pointer text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white"
              >
                <RotateCcw className="w-4 h-4" /> Reset Squad & Sample Data
              </motion.button>
            </div>
          </div>
        </motion.div>
      </div>
    </div>
  )}
</AnimatePresence>
  );
};
