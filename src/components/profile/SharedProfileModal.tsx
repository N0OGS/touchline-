import React, { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  X,
  Users,
  Copy,
  Check,
  QrCode,
  UserPlus,
  RefreshCw,
  Share2,
  Clock,
  ArrowRightLeft,
  Shield,
  Link,
  MessageSquare,
  Send,
  Sparkles,
  Camera,
  Upload,
  AlertCircle,
  VideoOff,
  Info,
  Trash2,
  LogIn,
} from 'lucide-react';
import {
  AuthClientState,
  getAuthState,
  signInWithGoogle,
  subscribeAuth,
} from '../../lib/authClient';
import QRCode from 'qrcode';
import jsQR from 'jsqr';
import {
  sharedProfileService,
  SharedProfileState,
  DEFAULT_STAFF_MEMBERS,
} from '../../services/sharedProfileService';
import { CoachProfile, StaffMember, StaffRole } from '../../types/coach';
import { triggerHaptic } from '../../utils/haptics';
import { normalizeShareCode } from '../../utils/shareCode';

const JOIN_STAFF_ROLES: StaffRole[] = [
  'Head Coach',
  'Lead Academy Coach',
  'Assistant Coach',
  'Fitness & Conditioning Trainer',
  'Goalkeeper Coach',
  'Sports Scientist / Analyst',
  'Club Physiotherapist',
];

interface SharedProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRefreshData?: () => void;
  initialJoinCode?: string | null;
  coachProfile?: CoachProfile;
}

export const SharedProfileModal: React.FC<SharedProfileModalProps> = ({
  isOpen,
  onClose,
  onRefreshData,
  initialJoinCode,
  coachProfile,
}) => {
  const [state, setState] = useState<SharedProfileState>(sharedProfileService.getState());
  const [authState, setAuthState] = useState<AuthClientState>(() => getAuthState());
  const [activeTab, setActiveTab] = useState<'roster' | 'chat' | 'activity' | 'join'>(
    initialJoinCode ? 'join' : 'roster'
  );
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState<string>('');
  const [showQr, setShowQr] = useState(false);
  const [isAddingStaff, setIsAddingStaff] = useState(false);
  const [newStaffName, setNewStaffName] = useState('');
  const [newStaffRole, setNewStaffRole] = useState<StaffRole>('Assistant Coach');
  const [newStaffEmail, setNewStaffEmail] = useState('');
  const [confirmRemoveStaffId, setConfirmRemoveStaffId] = useState<string | null>(null);
  const [staffActionFeedback, setStaffActionFeedback] = useState<string | null>(null);
  const staffFeedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [joinCodeInput, setJoinCodeInput] = useState(
    initialJoinCode ? normalizeShareCode(initialJoinCode) : ''
  );
  const [joinerName, setJoinerName] = useState(coachProfile?.name || state.activeStaff.name || '');
  const [joinerRole, setJoinerRole] = useState<StaffRole>(
    (JOIN_STAFF_ROLES.includes(coachProfile?.role as StaffRole)
      ? (coachProfile?.role as StaffRole)
      : state.activeStaff.role) || 'Assistant Coach'
  );
  const [joinerEmail, setJoinerEmail] = useState(coachProfile?.email || state.activeStaff.email || '');
  const [joinError, setJoinError] = useState<string | null>(null);
  const [joinSuccess, setJoinSuccess] = useState<string | null>(null);
  const [isJoining, setIsJoining] = useState(false);
  const [isSwitchingPersona, setIsSwitchingPersona] = useState(false);

  // QR Camera Scanner & Image decoder state
  const [isScanningCamera, setIsScanningCamera] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Chat Interface state
  const [chatInput, setChatInput] = useState('');
  const [chatCategory, setChatCategory] = useState<'general' | 'availability' | 'session' | 'medical'>('general');
  const [isSendingChat, setIsSendingChat] = useState(false);
  const chatScrollContainerRef = useRef<HTMLDivElement>(null);
  const joinSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (joinSuccessTimerRef.current) clearTimeout(joinSuccessTimerRef.current);
      if (staffFeedbackTimerRef.current) clearTimeout(staffFeedbackTimerRef.current);
    };
  }, []);

  useEffect(() => {
    const unsub = sharedProfileService.subscribe((s) => {
      setState(s);
    });
    const unsubAuth = subscribeAuth(setAuthState);
    return () => {
      unsub();
      unsubAuth();
    };
  }, []);

  // When initialJoinCode is passed (e.g. from deep link ?join_code=TL-8492), switch to join tab
  useEffect(() => {
    if (initialJoinCode) {
      const clean = normalizeShareCode(initialJoinCode);
      setJoinCodeInput(clean);
      setActiveTab('join');
    }
  }, [initialJoinCode]);

  // Sync Joining As identity with active coachProfile whenever modal opens or profile updates
  useEffect(() => {
    if (isOpen && coachProfile) {
      setJoinerName(coachProfile.name || '');
      if (JOIN_STAFF_ROLES.includes(coachProfile.role as StaffRole)) {
        setJoinerRole(coachProfile.role as StaffRole);
      }
      setJoinerEmail(coachProfile.email || '');
    }
  }, [isOpen, coachProfile?.id, coachProfile?.name, coachProfile?.role, coachProfile?.email]);

  // Clean up camera and confirmation state on modal close or unmount
  useEffect(() => {
    if (!isOpen) {
      stopCameraScanner();
      setConfirmRemoveStaffId(null);
    }
  }, [isOpen]);

  // Auto-scroll chat to bottom
  const scrollToBottom = () => {
    if (chatScrollContainerRef.current) {
      chatScrollContainerRef.current.scrollTop = chatScrollContainerRef.current.scrollHeight;
    }
  };

  useEffect(() => {
    if (activeTab === 'chat') {
      setTimeout(scrollToBottom, 60);
    }
  }, [activeTab, state.messages]);

  const [isOnlineSynced, setIsOnlineSynced] = useState<boolean>(true);
  const [isVerifyingSync, setIsVerifyingSync] = useState<boolean>(false);

  // Proactively ensure profile is published to server whenever modal opens or shareCode changes
  useEffect(() => {
    if (isOpen && state.profile) {
      setIsVerifyingSync(true);
      sharedProfileService
        .ensureProfileOnline()
        .then((res) => {
          setIsOnlineSynced(res.success);
        })
        .catch(() => {
          setIsOnlineSynced(false);
        })
        .finally(() => {
          setIsVerifyingSync(false);
        });
    }
  }, [isOpen, state.profile?.shareCode, showQr]);

  const handleManualReSync = async () => {
    setIsVerifyingSync(true);
    triggerHaptic('medium');
    const res = await sharedProfileService.ensureProfileOnline();
    setIsVerifyingSync(false);
    setIsOnlineSynced(res.success);
    if (res.success) {
      triggerHaptic('success');
    } else {
      triggerHaptic('warning');
    }
  };

  // Generate QR Code for sharing
  useEffect(() => {
    if (state.profile?.shareCode) {
      const shareUrl = sharedProfileService.getShareableLink();
      QRCode.toDataURL(shareUrl || `touchline://join?code=${state.profile.shareCode}`, {
        width: 260,
        margin: 2,
        color: {
          dark: '#000000',
          light: '#FFFFFF',
        },
      })
        .then((url) => setQrDataUrl(url))
        .catch((e) => console.warn('QR code generation error', e));
    }
  }, [state.profile?.shareCode]);

  const handleCopyCode = async () => {
    if (!state.profile?.shareCode) return;
    try {
      await navigator.clipboard.writeText(state.profile.shareCode);
      setCopiedCode(true);
      triggerHaptic('success');
      setTimeout(() => setCopiedCode(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleCopyLink = async () => {
    const link = sharedProfileService.getShareableLink();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopiedLink(true);
      triggerHaptic('success');
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback
    }
  };

  const handleSwitchPersona = (member: StaffMember) => {
    triggerHaptic('medium');
    sharedProfileService.switchStaffMember(member);
    setIsSwitchingPersona(false);
  };

  const handleAddStaff = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newStaffName.trim()) return;

    triggerHaptic('light');
    const res = await sharedProfileService.addStaffMember(
      newStaffName.trim(),
      newStaffRole,
      newStaffEmail.trim()
    );

    if (res.success) {
      triggerHaptic('success');
      setNewStaffName('');
      setNewStaffEmail('');
      setIsAddingStaff(false);
      setConfirmRemoveStaffId(null);
      if (staffFeedbackTimerRef.current) clearTimeout(staffFeedbackTimerRef.current);
      setStaffActionFeedback(`Added ${res.staff?.name || 'staff member'} to coaching staff`);
      staffFeedbackTimerRef.current = setTimeout(() => setStaffActionFeedback(null), 3000);
    }
  };

  const handleConfirmRemoveStaff = (staff: StaffMember) => {
    const removed = sharedProfileService.removeStaffMember(staff.id);
    setConfirmRemoveStaffId(null);
    if (removed) {
      triggerHaptic('success');
      if (staffFeedbackTimerRef.current) clearTimeout(staffFeedbackTimerRef.current);
      setStaffActionFeedback(`Removed ${staff.name} from coaching staff`);
      staffFeedbackTimerRef.current = setTimeout(() => setStaffActionFeedback(null), 3000);
    } else {
      triggerHaptic('warning');
    }
  };

  // Stop camera streaming and RAF loops
  const stopCameraScanner = () => {
    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    setIsScanningCamera(false);
    setCameraError(null);
  };

  // Frame decoding loop using jsQR
  const scanVideoFrame = () => {
    if (!videoRef.current || !canvasRef.current || !streamRef.current) return;

    const video = videoRef.current;
    if (video.readyState === video.HAVE_ENOUGH_DATA) {
      const canvas = canvasRef.current;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (ctx) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const imageData = ctx.getImageData(0, 0, canvas.width, canvas.height);
        const qr = jsQR(imageData.data, imageData.width, imageData.height, {
          inversionAttempts: 'dontInvert',
        });

        if (qr && qr.data) {
          const normalized = normalizeShareCode(qr.data);
          if (normalized) {
            triggerHaptic('success');
            stopCameraScanner();
            setJoinCodeInput(normalized);
            executeJoinWithCode(normalized);
            return;
          }
        }
      }
    }

    animFrameRef.current = requestAnimationFrame(scanVideoFrame);
  };

  // Start live camera stream
  const startCameraScanner = async () => {
    setCameraError(null);
    setJoinError(null);
    setJoinSuccess(null);
    setIsScanningCamera(true);
    triggerHaptic('light');

    try {
      if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
        throw new Error('Camera access is not supported by your browser or environment.');
      }

      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment', width: { ideal: 640 }, height: { ideal: 480 } },
      });
      streamRef.current = stream;

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        videoRef.current.setAttribute('playsinline', 'true');
        await videoRef.current.play();
        animFrameRef.current = requestAnimationFrame(scanVideoFrame);
      }
    } catch (err: any) {
      console.warn('Camera error:', err);
      setCameraError(
        err.name === 'NotAllowedError'
          ? 'Camera permission was denied. Please allow camera permissions or upload a QR image.'
          : err.message || 'Unable to access camera. Please enter code manually or upload QR image.'
      );
      setIsScanningCamera(false);
    }
  };

  // Upload and decode QR from saved photo/screenshot
  const handleQrImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setJoinError(null);
    setJoinSuccess(null);
    triggerHaptic('light');

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0);
          const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
          const qr = jsQR(imgData.data, imgData.width, imgData.height);
          if (qr && qr.data) {
            const normalized = normalizeShareCode(qr.data);
            triggerHaptic('success');
            setJoinCodeInput(normalized);
            executeJoinWithCode(normalized);
          } else {
            setJoinError('Could not detect a Touchline QR code in that image. Please verify or enter code manually.');
            triggerHaptic('warning');
          }
        }
      };
      img.src = reader.result as string;
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  // Execute squad join with code
  const executeJoinWithCode = async (codeToJoin: string) => {
    const cleanCode = normalizeShareCode(codeToJoin);
    if (!cleanCode) {
      setJoinError('Please enter a valid team share code (e.g. TL-8492).');
      return;
    }

    const effectiveName = (joinerName || coachProfile?.name || state.activeStaff.name || 'Coach').trim();
    const effectiveRole = joinerRole || (coachProfile?.role as StaffRole) || state.activeStaff.role || 'Assistant Coach';
    const effectiveEmail = (joinerEmail || coachProfile?.email || '').trim();

    if (!effectiveName) {
      setJoinError('Please enter your coach name before joining.');
      return;
    }

    setIsJoining(true);
    setJoinError(null);
    setJoinSuccess(null);
    triggerHaptic('light');

    const effectiveCoachSnapshot: CoachProfile | undefined = coachProfile
      ? {
          ...coachProfile,
          name: effectiveName,
          role: effectiveRole,
          email: effectiveEmail,
        }
      : undefined;

    const res = await sharedProfileService.joinProfile(
      cleanCode,
      {
        name: effectiveName,
        role: effectiveRole,
        email: effectiveEmail,
        coachId: coachProfile?.id,
      },
      effectiveCoachSnapshot
    );

    setIsJoining(false);
    if (res.success) {
      triggerHaptic('success');
      setJoinSuccess(`Joined ${cleanCode} as ${effectiveName} — full squad data synced!`);
      setJoinCodeInput('');
      setActiveTab('roster');
      onRefreshData?.();
      if (joinSuccessTimerRef.current) clearTimeout(joinSuccessTimerRef.current);
      joinSuccessTimerRef.current = setTimeout(() => {
        setJoinSuccess(null);
      }, 4000);
    } else {
      triggerHaptic('warning');
      setJoinError(res.error || 'Failed to connect. Please verify share code.');
    }
  };

  const handleJoinProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    executeJoinWithCode(joinCodeInput);
  };

  // Chat message submit handler
  const handleSendChatMessage = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!chatInput.trim() || isSendingChat) return;

    setIsSendingChat(true);
    triggerHaptic('medium');
    const textToSend = chatInput.trim();
    setChatInput('');

    await sharedProfileService.sendChatMessage(textToSend, chatCategory);
    setIsSendingChat(false);
    setTimeout(scrollToBottom, 50);
  };

  // Quick preset button handler for pitch-side updates
  const handleSendQuickPreset = async (
    presetText: string,
    category: 'general' | 'availability' | 'session' | 'medical'
  ) => {
    triggerHaptic('medium');
    await sharedProfileService.sendChatMessage(presetText, category);
    setTimeout(scrollToBottom, 50);
  };

  const formatTimestamp = (iso: string) => {
    try {
      const d = new Date(iso);
      return d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
    } catch {
      return '';
    }
  };

  if (!isOpen) return null;

  return (
    <AnimatePresence>
      <div className="fixed inset-0 z-50 overflow-hidden flex items-center justify-center p-2 sm:p-5">
        {/* Backdrop */}
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.2 }}
          onClick={onClose}
          className="absolute inset-0 bg-black/80 backdrop-blur-xs"
        />

        {/* Modal Window */}
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 15 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 15 }}
          transition={{ type: 'spring', damping: 28, stiffness: 350 }}
          className="relative w-full max-w-lg max-h-[94vh] bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-3xl text-black dark:text-white shadow-2xl flex flex-col overflow-hidden z-10"
        >
          {/* Header */}
          <div className="p-4 sm:p-5 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-2xl bg-black dark:bg-white text-white dark:text-black flex items-center justify-center font-black text-sm">
                <Users className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-black tracking-tight">Shared Coaching Profile</h2>
                  <span className="flex items-center gap-1 text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-neutral-600 dark:text-neutral-400">
                    <span
                      className={`w-1.5 h-1.5 rounded-full ${
                        state.wsConnected
                          ? 'bg-neutral-900 dark:bg-white animate-pulse'
                          : 'bg-neutral-400'
                      }`}
                    />
                    {state.wsConnected ? 'Live Sync' : 'Offline Buffer'}
                  </span>
                </div>
                <p className="text-xs text-neutral-500 truncate">
                  {state.profile?.name || 'Touchline Staff Workspace'}
                </p>
              </div>
            </div>

            <button
              onClick={onClose}
              aria-label="Close Shared Profile Modal"
              className="p-2 rounded-xl text-neutral-500 hover:text-black dark:hover:text-white hover:bg-neutral-100 dark:hover:bg-neutral-900 transition-colors cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {/* Navigation Tabs (Staff & Share | Staff Chat | Live Activity | Join Team) */}
          <div className="flex border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-1.5 gap-1 text-xs font-bold shrink-0">
            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setActiveTab('roster');
              }}
              className={`flex-1 py-2 px-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 text-[11px] sm:text-xs ${
                activeTab === 'roster'
                  ? 'bg-white dark:bg-neutral-950 text-black dark:text-white shadow-xs border border-neutral-200 dark:border-neutral-800'
                  : 'text-neutral-500 hover:text-black dark:hover:text-white'
              }`}
            >
              <Users className="w-3.5 h-3.5 shrink-0" />
              <span>Staff & Share</span>
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setActiveTab('chat');
              }}
              className={`flex-1 py-2 px-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 text-[11px] sm:text-xs relative ${
                activeTab === 'chat'
                  ? 'bg-white dark:bg-neutral-950 text-black dark:text-white shadow-xs border border-neutral-200 dark:border-neutral-800'
                  : 'text-neutral-500 hover:text-black dark:hover:text-white'
              }`}
            >
              <MessageSquare className="w-3.5 h-3.5 shrink-0" />
              <span>Staff Chat</span>
              {state.messages?.length > 0 && (
                <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-black text-white dark:bg-white dark:text-black font-mono font-bold">
                  {state.messages.length}
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setActiveTab('activity');
              }}
              className={`flex-1 py-2 px-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 text-[11px] sm:text-xs ${
                activeTab === 'activity'
                  ? 'bg-white dark:bg-neutral-950 text-black dark:text-white shadow-xs border border-neutral-200 dark:border-neutral-800'
                  : 'text-neutral-500 hover:text-black dark:hover:text-white'
              }`}
            >
              <Clock className="w-3.5 h-3.5 shrink-0" />
              <span className="hidden sm:inline">Activity</span>
              <span className="sm:hidden">Log</span>
              {state.profile?.activityFeed?.length ? (
                <span className="text-[9px] px-1.5 py-0.2 rounded-full bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                  {state.profile.activityFeed.length}
                </span>
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => {
                triggerHaptic('light');
                setActiveTab('join');
              }}
              className={`flex-1 py-2 px-2.5 rounded-xl transition-all cursor-pointer flex items-center justify-center gap-1 text-[11px] sm:text-xs ${
                activeTab === 'join'
                  ? 'bg-white dark:bg-neutral-950 text-black dark:text-white shadow-xs border border-neutral-200 dark:border-neutral-800'
                  : 'text-neutral-500 hover:text-black dark:hover:text-white'
              }`}
            >
              <Link className="w-3.5 h-3.5 shrink-0" />
              <span>Join</span>
            </button>
          </div>

          {/* Modal Body */}
          <div className="flex-1 overflow-y-auto">
            {state.isOnline && authState.isAuthReady && !authState.user && (
              <div className="mx-4 sm:mx-5 mt-4 p-3 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2 text-xs">
                <span className="text-neutral-700 dark:text-neutral-300">
                  Offline edits stay saved locally. Sign in with Google to sync shared staff online.
                </span>
                <button
                  type="button"
                  onClick={() => void signInWithGoogle()}
                  disabled={authState.isSigningIn}
                  className="px-2.5 py-1.5 rounded-xl bg-black text-white dark:bg-white dark:text-black font-bold text-[11px] uppercase tracking-wider shrink-0 flex items-center gap-1 cursor-pointer disabled:opacity-50"
                >
                  <LogIn className="w-3 h-3" />
                  {authState.isSigningIn ? 'Signing in...' : 'Sign in'}
                </button>
              </div>
            )}
            {/* 1. ROSTER & SHARE TAB */}
            {activeTab === 'roster' && (
              <div className="p-4 sm:p-5 space-y-5">
                {joinSuccess && (
                  <div className="p-3 rounded-2xl bg-black text-white dark:bg-white dark:text-black text-xs font-bold flex items-center gap-2 shadow-xs">
                    <Check className="w-4 h-4 shrink-0" />
                    <span>{joinSuccess}</span>
                  </div>
                )}
                {/* Active Coach Persona Banner & Quick Switch */}
                <div className="p-4 bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                      Your Active Device Persona
                    </span>
                    <button
                      type="button"
                      onClick={() => setIsSwitchingPersona(!isSwitchingPersona)}
                      className="text-xs font-bold text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      <ArrowRightLeft className="w-3.5 h-3.5" />
                      {isSwitchingPersona ? 'Close' : 'Switch Persona'}
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-xl bg-black dark:bg-white text-white dark:text-black flex items-center justify-center font-mono font-black text-sm">
                      {state.activeStaff.avatarInitials}
                    </div>
                    <div>
                      <div className="text-sm font-black flex items-center gap-1.5">
                        {state.activeStaff.name}
                        {state.activeStaff.isOwner && (
                          <span className="text-[9px] uppercase px-1.5 py-0.5 rounded-sm bg-neutral-200 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-bold">
                            Lead / Owner
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-neutral-500 font-medium">
                        {state.activeStaff.role}
                      </div>
                    </div>
                  </div>

                  {/* Switch Persona Drawer */}
                  {isSwitchingPersona && (
                    <motion.div
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: 'auto' }}
                      exit={{ opacity: 0, height: 0 }}
                      className="pt-2 border-t border-neutral-200 dark:border-neutral-800 space-y-1.5"
                    >
                      <p className="text-[11px] text-neutral-500">
                        Switch persona to simulate multi-side updates from another trainer:
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                        {(state.profile?.staff || DEFAULT_STAFF_MEMBERS).map((member) => (
                          <button
                            key={member.id}
                            type="button"
                            onClick={() => handleSwitchPersona(member)}
                            className={`p-2 rounded-xl text-left text-xs flex items-center gap-2 border transition-colors cursor-pointer ${
                              state.activeStaff.id === member.id
                                ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white font-bold'
                                : 'bg-white dark:bg-neutral-950 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400 text-neutral-700 dark:text-neutral-300'
                            }`}
                          >
                            <span className="w-6 h-6 rounded-md bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white flex items-center justify-center text-[10px] font-bold">
                              {member.avatarInitials}
                            </span>
                            <div className="truncate">
                              <div className="truncate font-semibold">{member.name}</div>
                              <div className="text-[10px] opacity-75 truncate">{member.role}</div>
                            </div>
                          </button>
                        ))}
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* Team Share Code & QR Code Card */}
                <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500 whitespace-nowrap">
                          Team Profile Sync Code
                        </span>
                        <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-black text-white dark:bg-white dark:text-black whitespace-nowrap shrink-0">
                          <span className="w-1.5 h-1.5 rounded-full bg-neutral-400 dark:bg-neutral-600 animate-pulse" />
                          {isVerifyingSync ? 'Syncing...' : isOnlineSynced ? 'Online & Ready' : 'Saved Locally'}
                        </span>
                      </div>
                      <h3 className="text-2xl font-mono font-black tracking-wider text-black dark:text-white mt-0.5">
                        {state.profile?.shareCode || 'TL-8492'}
                      </h3>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      <motion.button
                        whileTap={{ scale: 0.95 }}
                        type="button"
                        onClick={handleCopyCode}
                        className="py-1.5 px-3 bg-black dark:bg-white text-white dark:text-black rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer shadow-xs whitespace-nowrap"
                      >
                        {copiedCode ? <Check className="w-3.5 h-3.5 shrink-0" /> : <Copy className="w-3.5 h-3.5 shrink-0" />}
                        {copiedCode ? 'Copied' : 'Copy Code'}
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.95 }}
                        type="button"
                        onClick={() => {
                          triggerHaptic('light');
                          setShowQr(!showQr);
                        }}
                        className={`p-2 border rounded-xl cursor-pointer transition-colors ${
                          showQr
                            ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                            : 'bg-white dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 border-neutral-300 dark:border-neutral-700 hover:text-black dark:hover:text-white'
                        }`}
                        title="Show Pitch-side QR Code"
                      >
                        <QrCode className="w-4 h-4" />
                      </motion.button>

                      <motion.button
                        whileTap={{ scale: 0.95 }}
                        type="button"
                        disabled={isVerifyingSync}
                        onClick={handleManualReSync}
                        className="p-2 border border-neutral-300 dark:border-neutral-700 rounded-xl bg-white dark:bg-neutral-950 text-neutral-700 dark:text-neutral-300 hover:text-black dark:hover:text-white cursor-pointer disabled:opacity-40"
                        title="Force sync squad to online server"
                      >
                        <RefreshCw className={`w-4 h-4 ${isVerifyingSync ? 'animate-spin' : ''}`} />
                      </motion.button>
                    </div>
                  </div>

                  <p className="text-xs text-neutral-500">
                    Share this code or QR with your assistant coaches, fitness trainers, or physios so they can join and sync changes to this squad in real time.
                  </p>

                  {/* QR Code Presentation & Step-by-Step Instructions */}
                  {showQr && qrDataUrl && (
                    <motion.div
                      initial={{ opacity: 0, scale: 0.95 }}
                      animate={{ opacity: 1, scale: 1 }}
                      className="p-4 bg-white dark:bg-black border border-neutral-300 dark:border-neutral-700 rounded-2xl space-y-4 text-center"
                    >
                      <div className="flex items-center justify-between border-b border-neutral-200 dark:border-neutral-800 pb-2">
                        <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                          <QrCode className="w-4 h-4 text-neutral-500" />
                          Squad Join QR Code
                        </span>
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 font-bold">
                          Code: {state.profile?.shareCode || 'TL-8492'}
                        </span>
                      </div>

                      <div className="flex justify-center p-3 bg-white rounded-2xl inline-block mx-auto border border-neutral-200 shadow-xs">
                        <img
                          src={qrDataUrl}
                          alt="Touchline Profile Join QR Code"
                          className="w-48 h-48 rounded-lg object-contain"
                        />
                      </div>

                      <div className="flex flex-wrap items-center justify-center gap-2">
                        <button
                          type="button"
                          onClick={handleCopyLink}
                          className="px-3 py-1.5 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-bold text-neutral-800 dark:text-neutral-200 hover:text-black dark:hover:text-white flex items-center gap-1.5 cursor-pointer"
                        >
                          {copiedLink ? <Check className="w-3.5 h-3.5" /> : <Share2 className="w-3.5 h-3.5" />}
                          {copiedLink ? 'Link Copied to Clipboard!' : 'Copy Direct Invite Link'}
                        </button>
                      </div>

                      {/* Step-by-Step Instructions: How to use on another device */}
                      <div className="p-3.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl text-left space-y-2">
                        <div className="flex items-center gap-1.5 text-xs font-black uppercase tracking-wider text-black dark:text-white">
                          <Info className="w-4 h-4 text-neutral-500 shrink-0" />
                          How to Join on Another Device / Phone:
                        </div>
                        <ol className="text-xs text-neutral-700 dark:text-neutral-300 space-y-1.5 list-decimal list-inside font-medium leading-relaxed">
                          <li>
                            Open <strong className="font-bold text-black dark:text-white">Touchline</strong> on your other phone or tablet.
                          </li>
                          <li>
                            Tap the <strong className="font-bold text-black dark:text-white">Staff</strong> button in the top bar, then select the <strong className="font-bold text-black dark:text-white">Join</strong> tab.
                          </li>
                          <li>
                            Tap <strong className="font-bold text-black dark:text-white">"Scan QR with Camera"</strong> and point at this screen, or enter code <span className="font-mono font-bold text-black dark:text-white px-1.5 py-0.5 rounded bg-neutral-200 dark:bg-neutral-800">{state.profile?.shareCode || 'TL-8492'}</span>.
                          </li>
                          <li>
                            Tap <strong className="font-bold text-black dark:text-white">"Join & Download Squad"</strong> to download all squad players, test history, and live staff chat.
                          </li>
                        </ol>
                        <div className="pt-1 text-[11px] text-neutral-500 border-t border-neutral-200 dark:border-neutral-800">
                          Tip: Scanning with your phone's native camera app will open Touchline directly with this share code pre-filled.
                        </div>
                      </div>
                    </motion.div>
                  )}
                </div>

                {/* Coaching Staff Roster */}
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5">
                      <Shield className="w-3.5 h-3.5 text-neutral-500" />
                      Coaching Staff ({state.profile?.staff?.length || 0})
                    </span>

                    <button
                      type="button"
                      onClick={() => setIsAddingStaff(!isAddingStaff)}
                      className="text-xs font-bold text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white flex items-center gap-1 cursor-pointer"
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      {isAddingStaff ? 'Cancel' : '+ Add Staff'}
                    </button>
                  </div>

                  {/* Add Staff Form */}
                  {isAddingStaff && (
                    <form
                      onSubmit={handleAddStaff}
                      className="p-3.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3 text-xs"
                    >
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                          Coach / Trainer Name
                        </label>
                        <input
                          type="text"
                          required
                          placeholder="e.g. Oliver Nunag"
                          value={newStaffName}
                          onChange={(e) => setNewStaffName(e.target.value)}
                          className="w-full px-3 py-2 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl font-bold"
                        />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                          Staff Role
                        </label>
                        <select
                          value={newStaffRole}
                          onChange={(e) => setNewStaffRole(e.target.value as StaffRole)}
                          className="w-full px-3 py-2 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl font-bold"
                        >
                          <option value="Lead Academy Coach">Lead Academy Coach</option>
                          <option value="Assistant Coach">Assistant Coach</option>
                          <option value="Fitness & Conditioning Trainer">Fitness & Conditioning Trainer</option>
                          <option value="Goalkeeper Coach">Goalkeeper Coach</option>
                          <option value="Sports Scientist / Analyst">Sports Scientist / Analyst</option>
                          <option value="Club Physiotherapist">Club Physiotherapist</option>
                        </select>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                          Email (Optional)
                        </label>
                        <input
                          type="email"
                          placeholder="coach@club.com"
                          value={newStaffEmail}
                          onChange={(e) => setNewStaffEmail(e.target.value)}
                          className="w-full px-3 py-2 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl font-bold"
                        />
                      </div>
                      <button
                        type="submit"
                        className="w-full py-2 bg-black dark:bg-white text-white dark:text-black rounded-xl font-bold uppercase tracking-wider cursor-pointer"
                      >
                        Add to Staff Roster
                      </button>
                    </form>
                  )}

                  {staffActionFeedback && (
                    <div
                      role="status"
                      className="px-3 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 text-[11px] font-bold text-black dark:text-white flex items-center justify-between"
                    >
                      <span>{staffActionFeedback}</span>
                      <button
                        type="button"
                        onClick={() => setStaffActionFeedback(null)}
                        aria-label="Dismiss staff update message"
                        className="text-neutral-500 hover:text-black dark:hover:text-white cursor-pointer"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}

                  {/* Staff List */}
                  <div className="space-y-2">
                    {(state.profile?.staff || DEFAULT_STAFF_MEMBERS).map((staff) => {
                      const isCurrent = staff.id === state.activeStaff.id;
                      const canRemove = !staff.isOwner && !isCurrent;
                      const isConfirmingRemove = confirmRemoveStaffId === staff.id;
                      return (
                        <div
                          key={staff.id}
                          className="p-3 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex items-center gap-3 min-w-0">
                              <div className="w-9 h-9 shrink-0 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white font-mono font-bold flex items-center justify-center text-xs">
                                {staff.avatarInitials}
                              </div>
                              <div className="min-w-0">
                                <div className="text-xs font-black text-black dark:text-white flex items-center gap-1.5 flex-wrap">
                                  <span className="truncate">{staff.name}</span>
                                  {isCurrent && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-sm bg-black dark:bg-white text-white dark:text-black">
                                      YOU
                                    </span>
                                  )}
                                  {staff.isOwner && (
                                    <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-sm border border-neutral-300 dark:border-neutral-700 bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300">
                                      OWNER
                                    </span>
                                  )}
                                </div>
                                <div className="text-[11px] text-neutral-500 truncate">{staff.role}</div>
                              </div>
                            </div>

                            <div className="flex items-center gap-2.5 shrink-0">
                              <div className="text-right">
                                <span className="inline-flex items-center gap-1 text-[10px] font-bold text-neutral-500">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      staff.isOnline || isCurrent ? 'bg-neutral-900 dark:bg-white' : 'bg-neutral-400'
                                    }`}
                                  />
                                  {staff.isOnline || isCurrent ? 'Online' : 'Recent'}
                                </span>
                                {staff.lastActiveAt && (
                                  <div className="text-[9px] font-mono text-neutral-400">
                                    {formatTimestamp(staff.lastActiveAt)}
                                  </div>
                                )}
                              </div>

                              {canRemove && (
                                <button
                                  type="button"
                                  aria-label={`Remove ${staff.name}`}
                                  title={`Remove ${staff.name}`}
                                  onClick={() => {
                                    triggerHaptic('light');
                                    setConfirmRemoveStaffId(
                                      isConfirmingRemove ? null : staff.id
                                    );
                                  }}
                                  className={`p-2 rounded-xl border transition-colors cursor-pointer ${
                                    isConfirmingRemove
                                      ? 'bg-black dark:bg-white text-white dark:text-black border-black dark:border-white'
                                      : 'bg-white dark:bg-neutral-950 text-neutral-600 dark:text-neutral-400 border-neutral-200 dark:border-neutral-800 hover:text-black dark:hover:text-white hover:border-neutral-400 dark:hover:border-neutral-600'
                                  }`}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </div>

                          {isConfirmingRemove && canRemove && (
                            <div className="pt-2 border-t border-neutral-200 dark:border-neutral-800 flex items-center justify-between gap-2">
                              <span className="text-[11px] font-bold text-neutral-700 dark:text-neutral-300">
                                Remove {staff.name} from staff?
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  aria-label={`Cancel remove ${staff.name}`}
                                  onClick={() => {
                                    triggerHaptic('light');
                                    setConfirmRemoveStaffId(null);
                                  }}
                                  className="px-2.5 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-[11px] font-bold text-neutral-700 dark:text-neutral-300 hover:text-black dark:hover:text-white cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  aria-label={`Confirm remove ${staff.name}`}
                                  onClick={() => handleConfirmRemoveStaff(staff)}
                                  className="px-2.5 py-1.5 rounded-lg bg-black dark:bg-white text-white dark:text-black text-[11px] font-black uppercase tracking-wider cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}

            {/* 2. REAL-TIME STAFF CHAT TAB */}
            {activeTab === 'chat' && (
              <div className="flex flex-col h-[520px] max-h-[62vh]">
                {/* Channel banner */}
                <div className="px-4 py-2 bg-neutral-100 dark:bg-neutral-900 border-b border-neutral-200 dark:border-neutral-800 flex items-center justify-between text-xs shrink-0">
                  <div className="flex items-center gap-2">
                    <span className="w-2 h-2 rounded-full bg-black dark:bg-white animate-pulse" />
                    <span className="font-bold text-black dark:text-white">
                      {state.profile?.team || 'CDBS'} Staff Sync Channel
                    </span>
                  </div>
                  <span className="text-[10px] font-mono text-neutral-500">
                    {state.profile?.staff?.length || 3} Staff Active
                  </span>
                </div>

                {/* Quick updates suggestion chips */}
                <div className="p-2.5 bg-neutral-50 dark:bg-neutral-950/80 border-b border-neutral-200 dark:border-neutral-800 space-y-1.5 shrink-0">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 flex items-center justify-between">
                    <span>Quick Pitch-side Updates:</span>
                    <span className="font-mono text-[9px] text-neutral-400">Tap to send</span>
                  </div>
                  <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-none">
                    <button
                      type="button"
                      onClick={() => handleSendQuickPreset('Liam Escaño cleared for full sprint testing', 'medical')}
                      className="px-2.5 py-1 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-[11px] font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      🩺 Liam Escaño cleared
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendQuickPreset('Session starts 15 mins later due to pitch maintenance', 'session')}
                      className="px-2.5 py-1 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-[11px] font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      ⏱️ Session +15m delay
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendQuickPreset("Zsigmund absent today - Kalvine O'coner starting in goal", 'availability')}
                      className="px-2.5 py-1 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-[11px] font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      📋 Zsigmund absent today
                    </button>
                    <button
                      type="button"
                      onClick={() => handleSendQuickPreset('Bibs and cones set up on Pitch 2 for speed gates', 'session')}
                      className="px-2.5 py-1 rounded-full bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-[11px] font-medium text-neutral-700 dark:text-neutral-300 whitespace-nowrap cursor-pointer transition-colors"
                    >
                      ⚽ Pitch 2 setup ready
                    </button>
                  </div>
                </div>

                {/* Messages stream */}
                <div
                  ref={chatScrollContainerRef}
                  className="flex-1 overflow-y-auto p-4 space-y-3 bg-neutral-50/50 dark:bg-neutral-950/40"
                >
                  {state.messages?.length === 0 ? (
                    <div className="h-full flex flex-col items-center justify-center text-center p-6 text-neutral-400 text-xs">
                      <MessageSquare className="w-8 h-8 mb-2 opacity-40 text-black dark:text-white" />
                      <p className="font-bold">No messages in staff channel yet.</p>
                      <p className="text-[11px] mt-1 text-neutral-500">
                        Send a quick update to inform coaches of player availability or pitch changes.
                      </p>
                    </div>
                  ) : (
                    state.messages?.map((msg) => {
                      const isMe = msg.senderId === state.activeStaff.id;
                      return (
                        <div
                          key={msg.id}
                          className={`flex flex-col ${isMe ? 'items-end' : 'items-start'}`}
                        >
                          <div className="flex items-center gap-1.5 mb-1 px-1">
                            {!isMe && (
                              <span className="w-5 h-5 rounded-md bg-neutral-200 dark:bg-neutral-800 text-black dark:text-white font-mono text-[9px] font-bold flex items-center justify-center">
                                {msg.senderInitials}
                              </span>
                            )}
                            <span className="text-[10px] font-bold text-neutral-600 dark:text-neutral-400">
                              {isMe ? 'You' : msg.senderName}
                            </span>
                            <span className="text-[9px] text-neutral-400">
                              • {msg.senderRole}
                            </span>
                            {msg.category && msg.category !== 'general' && (
                              <span className="text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.2 rounded-full bg-neutral-200 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200">
                                {msg.category}
                              </span>
                            )}
                          </div>

                          <div
                            className={`max-w-[85%] rounded-2xl px-3.5 py-2 text-xs font-medium leading-relaxed break-words shadow-xs ${
                              isMe
                                ? 'bg-black text-white dark:bg-white dark:text-black rounded-br-xs'
                                : 'bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 text-black dark:text-white rounded-bl-xs'
                            }`}
                          >
                            {msg.text}
                          </div>

                          <span className="text-[9px] font-mono text-neutral-400 px-1 mt-0.5">
                            {formatTimestamp(msg.timestamp)}
                          </span>
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Chat input footer */}
                <form
                  onSubmit={handleSendChatMessage}
                  className="p-3 bg-white dark:bg-neutral-900 border-t border-neutral-200 dark:border-neutral-800 flex flex-col gap-2 shrink-0"
                >
                  {/* Category selector row */}
                  <div className="flex items-center gap-1.5 text-[10px] font-bold text-neutral-500 overflow-x-auto pb-0.5">
                    <span className="uppercase tracking-wider text-[9px] mr-1">Tag:</span>
                    {(['general', 'availability', 'session', 'medical'] as const).map((cat) => (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setChatCategory(cat)}
                        className={`px-2 py-0.5 rounded-md uppercase font-bold tracking-wider cursor-pointer transition-colors ${
                          chatCategory === cat
                            ? 'bg-black text-white dark:bg-white dark:text-black'
                            : 'bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:text-black dark:hover:text-white'
                        }`}
                      >
                        {cat}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      placeholder={`Update staff as ${state.activeStaff.name}...`}
                      value={chatInput}
                      onChange={(e) => setChatInput(e.target.value)}
                      className="flex-1 px-3.5 py-2 bg-neutral-100 dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-semibold text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-black dark:focus:border-white transition-colors"
                    />

                    <motion.button
                      whileTap={{ scale: 0.92 }}
                      type="submit"
                      disabled={!chatInput.trim() || isSendingChat}
                      className="p-2.5 bg-black dark:bg-white text-white dark:text-black rounded-xl font-bold uppercase tracking-wider cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed shadow-xs flex items-center justify-center shrink-0"
                      title="Send message"
                    >
                      <Send className="w-4 h-4" />
                    </motion.button>
                  </div>
                </form>
              </div>
            )}

            {/* 3. LIVE ACTIVITY AUDIT LOG TAB */}
            {activeTab === 'activity' && (
              <div className="p-4 sm:p-5 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white">
                    Bidirectional Change Log
                  </span>
                  <span className="text-[10px] font-mono text-neutral-400">
                    Seq #{state.profile?.lastSeq ?? 0} • v{state.profile?.version || 1}
                  </span>
                </div>

                {state.profile?.activityFeed?.length === 0 ? (
                  <div className="p-8 text-center text-neutral-400 text-xs">
                    No changes recorded yet. Edits made by any coach will appear here in real time.
                  </div>
                ) : (
                  <div className="space-y-2">
                    {state.profile?.activityFeed?.map((item) => (
                      <div
                        key={item.id}
                        className="p-3 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl text-xs space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-black text-black dark:text-white flex items-center gap-1.5">
                            {item.staffName}
                            <span className="text-[10px] font-normal text-neutral-500">
                              ({item.staffRole})
                            </span>
                          </span>
                          <span className="text-[10px] font-mono text-neutral-400">
                            {formatTimestamp(item.timestamp)}
                          </span>
                        </div>
                        <div className="text-neutral-700 dark:text-neutral-300 font-semibold">
                          {item.action}
                        </div>
                        {item.details && (
                          <div className="text-[11px] text-neutral-500">{item.details}</div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* 4. JOIN TEAM TAB */}
            {activeTab === 'join' && (
              <div className="p-4 sm:p-5 space-y-4">
                {/* Hidden canvas and file input for QR decoding */}
                <canvas ref={canvasRef} className="hidden" />
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/*"
                  capture="environment"
                  className="hidden"
                  onChange={handleQrImageUpload}
                />

                {/* Camera Live Scanner Modal Overlay / Box */}
                {isScanningCamera ? (
                  <div className="relative rounded-2xl overflow-hidden border-2 border-black dark:border-white bg-black flex flex-col items-center justify-center min-h-[260px] p-4">
                    <video
                      ref={videoRef}
                      className="absolute inset-0 w-full h-full object-cover"
                      playsInline
                      muted
                    />

                    {/* Reticle Focus Viewfinder */}
                    <div className="relative z-10 w-48 h-48 border-2 border-white/90 rounded-2xl flex flex-col justify-between p-2 shadow-2xl">
                      <div className="flex justify-between">
                        <div className="w-5 h-5 border-t-4 border-l-4 border-white" />
                        <div className="w-5 h-5 border-t-4 border-r-4 border-white" />
                      </div>
                      <div className="text-center text-[10px] font-mono font-bold tracking-wider uppercase text-white bg-black/60 px-2 py-0.5 rounded-full mx-auto backdrop-blur-xs">
                        Point at Squad QR
                      </div>
                      <div className="flex justify-between">
                        <div className="w-5 h-5 border-b-4 border-l-4 border-white" />
                        <div className="w-5 h-5 border-b-4 border-r-4 border-white" />
                      </div>
                    </div>

                    {/* Cancel Scan Button */}
                    <button
                      type="button"
                      onClick={stopCameraScanner}
                      className="relative z-10 mt-4 px-4 py-1.5 bg-black/80 hover:bg-black text-white border border-white/40 rounded-xl text-xs font-bold uppercase tracking-wider flex items-center gap-1.5 cursor-pointer backdrop-blur-xs"
                    >
                      <VideoOff className="w-3.5 h-3.5" />
                      Cancel Camera
                    </button>
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={startCameraScanner}
                      className="p-3 rounded-2xl bg-black dark:bg-white text-white dark:text-black flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:opacity-90 transition-opacity text-center shadow-xs"
                    >
                      <Camera className="w-5 h-5" />
                      <span className="text-[11px] font-black uppercase tracking-wider">
                        Scan QR with Camera
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="p-3 rounded-2xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-black dark:text-white flex flex-col items-center justify-center gap-1.5 cursor-pointer hover:border-black dark:hover:border-white transition-colors text-center"
                    >
                      <Upload className="w-5 h-5" />
                      <span className="text-[11px] font-black uppercase tracking-wider">
                        Upload QR Image
                      </span>
                    </button>
                  </div>
                )}

                {cameraError && (
                  <div className="p-3 bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 rounded-xl text-xs font-medium text-black dark:text-white flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>{cameraError}</span>
                  </div>
                )}

                <div className="p-4 bg-neutral-50 dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-black uppercase tracking-wider text-black dark:text-white block">
                      Or Enter Team Code
                    </span>
                    <span className="text-[10px] font-mono text-neutral-400">
                      e.g. TL-8492 or 8492
                    </span>
                  </div>
                  <p className="text-xs text-neutral-500">
                    Enter the code or paste the link shared by the head coach. All squad players, sessions, and live chat will download instantly to this device.
                  </p>

                  <form onSubmit={handleJoinProfile} className="space-y-3">
                    {/* Joining Profile Card - ensures every joining user/instance is added to squad staff */}
                    <div className="p-3 rounded-xl bg-white dark:bg-neutral-950 border border-neutral-200 dark:border-neutral-800 space-y-2.5">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-black uppercase tracking-wider text-neutral-500">
                          Joining As (Added to Squad Staff)
                        </span>
                        {coachProfile?.club && (
                          <span className="text-[10px] font-mono font-bold text-neutral-400">
                            {coachProfile.club}
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                            Your Name
                          </label>
                          <input
                            type="text"
                            placeholder="Coach Name"
                            value={joinerName}
                            onChange={(e) => setJoinerName(e.target.value)}
                            className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                          />
                        </div>
                        <div>
                          <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                            Staff Role
                          </label>
                          <select
                            value={joinerRole}
                            onChange={(e) => setJoinerRole(e.target.value as StaffRole)}
                            className="w-full px-2.5 py-2 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                          >
                            {JOIN_STAFF_ROLES.map((r) => (
                              <option key={r} value={r}>
                                {r}
                              </option>
                            ))}
                          </select>
                        </div>
                      </div>
                      <div>
                        <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                          Email (Optional)
                        </label>
                        <input
                          type="email"
                          placeholder="coach@club.app"
                          value={joinerEmail}
                          onChange={(e) => setJoinerEmail(e.target.value)}
                          className="w-full px-2.5 py-1.5 bg-neutral-50 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-700 rounded-lg text-xs text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                        />
                      </div>
                    </div>

                    <div>
                      <label className="text-[10px] font-bold uppercase text-neutral-500 block mb-1">
                        Team Share Code or URL
                      </label>
                      <div className="relative">
                        <input
                          type="text"
                          placeholder="e.g. TL-8492, 8492, or paste link"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value)}
                          onBlur={(e) => {
                            const cleaned = normalizeShareCode(e.target.value);
                            if (cleaned) setJoinCodeInput(cleaned);
                          }}
                          className="w-full px-3 py-2.5 bg-white dark:bg-neutral-950 border border-neutral-300 dark:border-neutral-700 rounded-xl font-mono font-bold text-sm tracking-wider uppercase text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white"
                        />
                        {joinCodeInput && (
                          <button
                            type="button"
                            onClick={() => setJoinCodeInput('')}
                            className="absolute right-2.5 top-1/2 -translate-y-1/2 text-neutral-400 hover:text-black dark:hover:text-white text-xs font-bold p-1 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {joinError && (
                      <div className="p-2.5 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-xs font-bold text-black dark:text-white">
                        {joinError}
                      </div>
                    )}

                    {joinSuccess && (
                      <div className="p-2.5 rounded-xl bg-neutral-200 dark:bg-neutral-800 text-xs font-bold text-black dark:text-white flex items-center gap-1.5">
                        <Check className="w-4 h-4" />
                        {joinSuccess}
                      </div>
                    )}

                    <motion.button
                      whileTap={{ scale: 0.96 }}
                      type="submit"
                      disabled={isJoining || !joinCodeInput.trim()}
                      className="w-full py-2.5 bg-black dark:bg-white text-white dark:text-black rounded-xl font-bold text-xs uppercase tracking-wider cursor-pointer disabled:opacity-50 flex items-center justify-center gap-2 shadow-xs"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${isJoining ? 'animate-spin' : ''}`} />
                      {isJoining ? 'Connecting & Downloading Squad...' : 'Join & Download Squad'}
                    </motion.button>
                  </form>
                </div>
              </div>
            )}
          </div>

          {/* Modal Footer */}
          <div className="p-3 sm:p-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 flex items-center justify-between text-xs shrink-0">
            <span className="text-neutral-500 font-mono text-[11px] truncate max-w-[200px]">
              Profile: {state.profile?.shareCode || 'TL-8492'}
            </span>
            <button
              type="button"
              onClick={onClose}
              className="py-1.5 px-4 bg-black dark:bg-white text-white dark:text-black rounded-xl font-bold uppercase tracking-wider cursor-pointer text-xs shadow-xs"
            >
              Done
            </button>
          </div>
        </motion.div>
      </div>
    </AnimatePresence>
  );
};
