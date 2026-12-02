import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  sharedProfileService,
  SharedProfileState,
} from '../../services/sharedProfileService';
import {
  AuthClientState,
  getAuthState,
  signInWithGoogle,
  subscribeAuth,
} from '../../lib/authClient';
import { StaffChatMessage } from '../../types/coach';
import {
  Activity,
  CheckCircle2,
  ClipboardCheck,
  HeartPulse,
  LogIn,
  MessageSquare,
  Send,
  Timer,
  Users,
  WifiOff,
} from 'lucide-react';

interface ChatTabProps {
  onOpenSharedProfile: () => void;
}

type ChatCategoryFilter = 'all' | 'general' | 'availability' | 'session' | 'medical';
type ChatCategory = Exclude<ChatCategoryFilter, 'all'>;

const CATEGORY_OPTIONS: { id: ChatCategoryFilter; label: string }[] = [
  { id: 'all', label: 'All' },
  { id: 'general', label: 'General' },
  { id: 'availability', label: 'Availability' },
  { id: 'session', label: 'Session' },
  { id: 'medical', label: 'Medical' },
];

const QUICK_PITCH_PRESETS: {
  label: string;
  text: string;
  category: ChatCategory;
  icon: React.FC<{ className?: string }>;
}[] = [
  {
    label: 'Pitch ready',
    text: 'Training pitch & cones are set up and ready for warm-up.',
    category: 'session',
    icon: Activity,
  },
  {
    label: 'Attendance logged',
    text: 'Squad attendance check is updated for today.',
    category: 'availability',
    icon: ClipboardCheck,
  },
  {
    label: 'Live timer next',
    text: 'Moving into timed drill stations in 5 minutes.',
    category: 'session',
    icon: Timer,
  },
  {
    label: 'Medical check',
    text: 'Please review player availability / injury status before full contact.',
    category: 'medical',
    icon: HeartPulse,
  },
];

function formatMessageTime(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

function formatMessageDay(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) return '';
  return parsed.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
  });
}

export const ChatTab: React.FC<ChatTabProps> = ({ onOpenSharedProfile }) => {
  const [sharedState, setSharedState] = useState<SharedProfileState>(() =>
    sharedProfileService.getState()
  );
  const [authState, setAuthState] = useState<AuthClientState>(() => getAuthState());
  const [categoryFilter, setCategoryFilter] = useState<ChatCategoryFilter>('all');
  const [composeCategory, setComposeCategory] = useState<ChatCategory>('general');
  const [draftText, setDraftText] = useState<string>('');
  const [isSending, setIsSending] = useState<boolean>(false);
  const [sendFeedback, setSendFeedback] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const previousCountRef = useRef<number>(sharedState.messages.length);

  useEffect(() => {
    const unsubShared = sharedProfileService.subscribe((next) => {
      setSharedState(next);
    });
    const unsubAuth = subscribeAuth((nextAuth) => {
      setAuthState(nextAuth);
    });
    return () => {
      unsubShared();
      unsubAuth();
    };
  }, []);

  const staffList = sharedState.profile?.staff || [];
  const onlineCount = useMemo(
    () => staffList.filter((st) => st.isOnline).length,
    [staffList]
  );

  const filteredMessages = useMemo(() => {
    const list = sharedState.messages || [];
    if (categoryFilter === 'all') return list;
    return list.filter((msg) => (msg.category || 'general') === categoryFilter);
  }, [sharedState.messages, categoryFilter]);

  const categoryCounts = useMemo(() => {
    const counts: Record<ChatCategoryFilter, number> = {
      all: (sharedState.messages || []).length,
      general: 0,
      availability: 0,
      session: 0,
      medical: 0,
    };
    for (const m of sharedState.messages || []) {
      const cat = (m.category || 'general') as ChatCategory;
      if (counts[cat] !== undefined) counts[cat] += 1;
    }
    return counts;
  }, [sharedState.messages]);

  useEffect(() => {
    if (filteredMessages.length > previousCountRef.current || previousCountRef.current === 0) {
      messagesEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
    }
    previousCountRef.current = filteredMessages.length;
  }, [filteredMessages.length]);

  const handleSendText = async (textToSend: string, categoryToUse: ChatCategory) => {
    const trimmed = textToSend.trim();
    if (!trimmed || isSending) return;
    setIsSending(true);
    setSendFeedback(null);
    try {
      const res = await sharedProfileService.sendChatMessage(trimmed, categoryToUse);
      if (res.success) {
        setDraftText('');
        if (categoryFilter !== 'all' && categoryFilter !== categoryToUse) {
          setCategoryFilter('all');
        }
      } else {
        setSendFeedback(res.error || 'Could not send message.');
      }
    } finally {
      setIsSending(false);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void handleSendText(draftText, composeCategory);
  };

  const syncBadgeLabel = !sharedState.isOnline
    ? 'Offline · Saved Locally'
    : sharedState.wsConnected
      ? 'Live Staff Channel'
      : sharedState.authRequired
        ? 'Local Mode · Sign In to Broadcast'
        : 'Squad Channel Ready';

  return (
    <div className="flex-1 flex flex-col p-3 sm:p-5 max-w-5xl mx-auto w-full pb-6 select-none min-h-0">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-3.5 border-b border-neutral-200 dark:border-neutral-800">
        <div>
          <h2 className="text-lg sm:text-xl font-black uppercase tracking-tight text-black dark:text-white flex items-center gap-2">
            <MessageSquare className="w-5 h-5 text-neutral-500 shrink-0" />
            <span>{sharedState.profile?.name || 'Coaching Staff'} Chat</span>
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5 flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 font-medium text-neutral-700 dark:text-neutral-300">
              {!sharedState.isOnline ? (
                <WifiOff className="w-3.5 h-3.5 text-neutral-500" />
              ) : (
                <span
                  className={`w-2 h-2 rounded-full ${
                    sharedState.wsConnected
                      ? 'bg-black dark:bg-white'
                      : 'bg-neutral-400 dark:bg-neutral-600'
                  }`}
                />
              )}
              {syncBadgeLabel}
            </span>
            <span aria-hidden="true">·</span>
            <span className="tabular-nums">
              {onlineCount}/{staffList.length} staff active
            </span>
            {sharedState.profile?.shareCode && (
              <>
                <span aria-hidden="true">·</span>
                <span className="font-mono font-bold text-black dark:text-white">
                  {sharedState.profile.shareCode}
                </span>
              </>
            )}
          </p>
        </div>

        <button
          type="button"
          onClick={onOpenSharedProfile}
          className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-xs font-bold uppercase tracking-wider text-black dark:text-white flex items-center gap-1.5 cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0"
        >
          <Users className="w-3.5 h-3.5" />
          <span>Staff &amp; Share</span>
        </button>
      </div>

      {/* Staff Presence Strip */}
      {staffList.length > 0 && (
        <div
          aria-label="Coaching Staff Members"
          className="flex items-center gap-2 overflow-x-auto py-3 border-b border-neutral-200 dark:border-neutral-800 no-scrollbar"
        >
          {staffList.map((member) => {
            const isSelf = member.id === sharedState.activeStaff.id;
            return (
              <div
                key={member.id}
                className={`flex items-center gap-2 px-2.5 py-1.5 rounded-xl border shrink-0 ${
                  isSelf
                    ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                    : 'bg-white dark:bg-neutral-900 text-black dark:text-white border-neutral-200 dark:border-neutral-800'
                }`}
              >
                <div
                  className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-black font-mono relative shrink-0 ${
                    isSelf
                      ? 'bg-white text-black dark:bg-black dark:text-white'
                      : 'bg-neutral-100 dark:bg-neutral-800 text-black dark:text-white'
                  }`}
                >
                  {member.avatarInitials}
                  <span
                    title={member.isOnline ? 'Online' : 'Offline'}
                    className={`absolute -bottom-0.5 -right-0.5 w-2 h-2 rounded-full border ${
                      isSelf ? 'border-black dark:border-white' : 'border-white dark:border-neutral-900'
                    } ${
                      member.isOnline
                        ? isSelf
                          ? 'bg-white dark:bg-black'
                          : 'bg-black dark:bg-white'
                        : 'bg-neutral-400 dark:bg-neutral-600'
                    }`}
                  />
                </div>
                <div className="min-w-0 leading-tight">
                  <div className="text-xs font-bold truncate">
                    {member.name}
                    {isSelf ? ' (You)' : ''}
                  </div>
                  <div
                    className={`text-[10px] truncate ${
                      isSelf
                        ? 'text-neutral-300 dark:text-neutral-700'
                        : 'text-neutral-500 dark:text-neutral-400'
                    }`}
                  >
                    {member.role}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Non-blocking Auth Prompt when Online & Unauthenticated */}
      {sharedState.isOnline && authState.isAuthReady && !authState.user && (
        <div className="mt-3 p-3 rounded-xl bg-neutral-100 dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
          <span className="text-neutral-700 dark:text-neutral-300">
            Messages save on this device. Sign in with Google to broadcast in real time to remote co-coaches.
          </span>
          <button
            type="button"
            onClick={() => void signInWithGoogle()}
            disabled={authState.isSigningIn}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-black text-white dark:bg-white dark:text-black font-bold text-[11px] uppercase tracking-wider flex items-center gap-1.5 cursor-pointer self-start sm:self-auto whitespace-nowrap shrink-0 disabled:opacity-50"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{authState.isSigningIn ? 'Signing In...' : 'Sign In for Live Chat'}</span>
          </button>
        </div>
      )}

      {/* Category Filters */}
      <div className="flex items-center gap-1.5 overflow-x-auto py-3 no-scrollbar">
        {CATEGORY_OPTIONS.map((opt) => {
          const isActive = categoryFilter === opt.id;
          return (
            <button
              key={opt.id}
              type="button"
              aria-pressed={isActive}
              onClick={() => setCategoryFilter(opt.id)}
              className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold uppercase tracking-wider border transition-colors cursor-pointer whitespace-nowrap shrink-0 flex items-center gap-1.5 ${
                isActive
                  ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white'
                  : 'bg-white dark:bg-neutral-900 text-neutral-600 dark:text-neutral-300 border-neutral-200 dark:border-neutral-800 hover:border-neutral-400'
              }`}
            >
              <span>{opt.label}</span>
              <span
                className={`text-[10px] font-mono tabular-nums ${
                  isActive
                    ? 'text-neutral-300 dark:text-neutral-700'
                    : 'text-neutral-400 dark:text-neutral-500'
                }`}
              >
                {categoryCounts[opt.id]}
              </span>
            </button>
          );
        })}
      </div>

      {/* Messages Container */}
      <div className="flex-1 bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl flex flex-col overflow-hidden min-h-[340px]">
        <div
          data-testid="chat-messages-list"
          className="flex-1 overflow-y-auto p-3 sm:p-4 space-y-3"
        >
          {filteredMessages.length === 0 ? (
            <div className="h-full min-h-[240px] flex flex-col items-center justify-center text-center px-4">
              <div className="w-11 h-11 rounded-2xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center mb-3 text-neutral-500">
                <MessageSquare className="w-5 h-5" />
              </div>
              <h3 className="text-sm font-black uppercase tracking-wider text-black dark:text-white">
                {categoryFilter === 'all'
                  ? 'No Staff Messages Yet'
                  : `No ${categoryFilter} Messages Yet`}
              </h3>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-1 max-w-sm">
                Coordinate session timing, player availability, and medical notes with your coaching staff.
              </p>
            </div>
          ) : (
            filteredMessages.map((msg: StaffChatMessage, idx: number) => {
              const isOwn = msg.senderId === sharedState.activeStaff.id;
              const prev = idx > 0 ? filteredMessages[idx - 1] : null;
              const showDayDivider =
                !prev || formatMessageDay(prev.timestamp) !== formatMessageDay(msg.timestamp);
              const catLabel = msg.category || 'general';

              return (
                <React.Fragment key={msg.id}>
                  {showDayDivider && formatMessageDay(msg.timestamp) && (
                    <div className="flex items-center gap-3 py-1">
                      <div className="flex-1 h-px bg-neutral-200 dark:bg-neutral-800" />
                      <span className="text-[10px] font-mono font-bold uppercase tracking-wider text-neutral-400">
                        {formatMessageDay(msg.timestamp)}
                      </span>
                      <div className="flex-1 h-px bg-neutral-200 dark:bg-neutral-800" />
                    </div>
                  )}

                  <div className={`flex flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                    <div
                      className={`max-w-[88%] sm:max-w-[75%] rounded-2xl px-3.5 py-2.5 border ${
                        isOwn
                          ? 'bg-black text-white dark:bg-white dark:text-black border-black dark:border-white rounded-br-sm'
                          : 'bg-neutral-50 dark:bg-neutral-950 text-black dark:text-white border-neutral-200 dark:border-neutral-800 rounded-bl-sm'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2 mb-1">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[11px] font-black truncate">
                            {isOwn ? `${msg.senderName} (You)` : msg.senderName}
                          </span>
                          <span
                            className={`text-[10px] truncate ${
                              isOwn
                                ? 'text-neutral-300 dark:text-neutral-700'
                                : 'text-neutral-500 dark:text-neutral-400'
                            }`}
                          >
                            · {msg.senderRole}
                          </span>
                        </div>
                        <span
                          className={`text-[9px] font-mono uppercase tracking-wider shrink-0 ${
                            isOwn
                              ? 'text-neutral-300 dark:text-neutral-700'
                              : 'text-neutral-500 dark:text-neutral-400'
                          }`}
                        >
                          {catLabel}
                        </span>
                      </div>

                      <p className="text-xs sm:text-[13px] leading-relaxed whitespace-pre-wrap break-words">
                        {msg.text}
                      </p>

                      <div
                        className={`mt-1 text-[10px] font-mono tabular-nums text-right ${
                          isOwn
                            ? 'text-neutral-300 dark:text-neutral-600'
                            : 'text-neutral-400 dark:text-neutral-500'
                        }`}
                      >
                        {formatMessageTime(msg.timestamp)}
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
          <div ref={messagesEndRef} />
        </div>

        {/* Quick Pitch-Side Presets + Composer */}
        <div className="border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-950 p-3 space-y-2.5">
          <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
            <span className="text-[10px] font-black uppercase tracking-wider text-neutral-400 shrink-0 mr-1">
              Quick:
            </span>
            {QUICK_PITCH_PRESETS.map((preset) => {
              const Icon = preset.icon;
              return (
                <button
                  key={preset.label}
                  type="button"
                  disabled={isSending}
                  onClick={() => void handleSendText(preset.text, preset.category)}
                  className="min-h-[34px] px-2.5 py-1 rounded-lg bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 hover:border-black dark:hover:border-white text-[11px] font-bold text-black dark:text-white flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <Icon className="w-3.5 h-3.5 text-neutral-500 shrink-0" />
                  <span>{preset.label}</span>
                </button>
              );
            })}
          </div>

          {sendFeedback && (
            <div className="text-[11px] font-semibold text-neutral-600 dark:text-neutral-300 flex items-center gap-1.5">
              <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
              <span>{sendFeedback}</span>
            </div>
          )}

          <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
            <select
              aria-label="Message category"
              value={composeCategory}
              onChange={(e) => setComposeCategory(e.target.value as ChatCategory)}
              className="min-h-[44px] px-3 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-xs font-bold text-black dark:text-white focus:outline-none focus:border-black dark:focus:border-white cursor-pointer sm:w-36 shrink-0"
            >
              <option value="general">General</option>
              <option value="availability">Availability</option>
              <option value="session">Session</option>
              <option value="medical">Medical</option>
            </select>

            <div className="flex-1 flex items-center gap-2">
              <input
                type="text"
                aria-label="Message coaching staff"
                value={draftText}
                onChange={(e) => setDraftText(e.target.value)}
                placeholder={`Message ${sharedState.profile?.team || 'squad'} staff as ${sharedState.activeStaff.name}...`}
                className="flex-1 min-h-[44px] px-3.5 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-300 dark:border-neutral-800 text-xs sm:text-sm font-medium text-black dark:text-white placeholder:text-neutral-400 focus:outline-none focus:border-black dark:focus:border-white"
              />
              <button
                type="submit"
                disabled={!draftText.trim() || isSending}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-black dark:bg-white text-white dark:text-black text-xs font-black uppercase tracking-wider hover:opacity-90 disabled:opacity-40 transition-opacity cursor-pointer flex items-center gap-1.5 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Send</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
