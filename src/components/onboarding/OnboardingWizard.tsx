import React, { useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { TouchlineLogo } from '../common/TouchlineLogo';
import { CoachProfile, Player, StandardPosition, STANDARD_POSITIONS, StaffMember, StaffRole } from '../../types/coach';
import { createDefaultSamplePlayers } from '../../services/storage';
import { DEFAULT_STAFF_MEMBERS } from '../../services/sharedProfileService';
import {
  UserCheck,
  Users,
  Shield,
  CheckCircle,
  ChevronRight,
  ChevronLeft,
  Plus,
  Trash2,
  FileText,
  UserPlus,
  RotateCcw,
  CheckCircle2,
  Database,
} from 'lucide-react';

interface OnboardingProps {
  initialProfile: CoachProfile;
  onComplete: (profile: CoachProfile, players: Player[], staff: StaffMember[]) => void;
  onSkip: () => void;
}

export const OnboardingWizard: React.FC<OnboardingProps> = ({
  initialProfile,
  onComplete,
  onSkip,
}) => {
  const [step, setStep] = useState<number>(1);
  const [profile, setProfile] = useState<CoachProfile>(initialProfile);
  const [players, setPlayers] = useState<Player[]>(() =>
    createDefaultSamplePlayers(initialProfile.activeTeam || 'CDBS')
  );

  // Additional staff members state (Lead Coach in Step 1 is owner; defaults to Joseph Macatangay, Oliver Nunag, Raj Regaspi)
  const [staffList, setStaffList] = useState<StaffMember[]>(() =>
    DEFAULT_STAFF_MEMBERS.filter(
      (s) => !s.isOwner && s.name.toLowerCase() !== (initialProfile.name || '').trim().toLowerCase()
    )
  );
  const [draftStaffName, setDraftStaffName] = useState('');
  const [draftStaffRole, setDraftStaffRole] = useState<StaffRole>('Assistant Coach');
  const [draftStaffEmail, setDraftStaffEmail] = useState('');

  // Draft player form state
  const [draftName, setDraftName] = useState('');
  const [draftNumber, setDraftNumber] = useState<number>(players.length + 1);
  const [draftPosition, setDraftPosition] = useState<StandardPosition>('CM');

  // Bulk paste state
  const [showBulkPaste, setShowBulkPaste] = useState(false);
  const [bulkInput, setBulkInput] = useState('');

  // Add individual player
  const handleAddPlayer = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draftName.trim()) return;

    const newPlayer: Player = {
      id: `ply_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: draftName.trim(),
      shirtNumber: Number(draftNumber) || players.length + 1,
      team: profile.activeTeam || 'CDBS',
      position: draftPosition,
      isInjured: false,
      isArchived: false,
      createdAt: new Date().toISOString(),
    };

    setPlayers([...players, newPlayer]);
    setDraftName('');
    setDraftNumber(players.length + 2);
  };

  // Bulk paste player roster parser
  const handleProcessBulkPaste = () => {
    if (!bulkInput.trim()) return;

    const lines = bulkInput.split('\n').map((l) => l.trim()).filter(Boolean);
    const parsedPlayers: Player[] = [];

    lines.forEach((line, idx) => {
      // Try to parse format: "1. Jack Grealish (CM)" or "7, Bukayo Saka, W" or "Harry Kane"
      const clean = line.replace(/^\d+[\.\,\-\)]\s*/, '').trim();
      let pos: StandardPosition = 'CM';

      // Detect position in parenthesis or comma
      const posMatch = line.match(/\((GK|CB|FB\/WB|CM|W|ST)\)/i) || line.match(/,(GK|CB|FB\/WB|CM|W|ST)/i);
      if (posMatch) {
        const found = STANDARD_POSITIONS.find((p) => p.toLowerCase() === posMatch[1].toLowerCase());
        if (found) pos = found;
      }

      // Detect shirt number at start
      const numMatch = line.match(/^(\d+)/);
      const shirtNum = numMatch ? parseInt(numMatch[1], 10) : players.length + idx + 1;

      const name = clean.replace(/\s*\((GK|CB|FB\/WB|CM|W|ST)\)/i, '').replace(/,(GK|CB|FB\/WB|CM|W|ST)/i, '').trim();

      if (name) {
        parsedPlayers.push({
          id: `ply_${Date.now()}_${idx}_${Math.random().toString(36).substring(2, 6)}`,
          name,
          shirtNumber: shirtNum,
          team: profile.activeTeam || 'CDBS',
          position: pos,
          isInjured: false,
          isArchived: false,
          createdAt: new Date().toISOString(),
        });
      }
    });

    if (parsedPlayers.length > 0) {
      setPlayers([...players, ...parsedPlayers]);
      setBulkInput('');
      setShowBulkPaste(false);
    }
  };

  const handleRemovePlayer = (id: string) => {
    setPlayers(players.filter((p) => p.id !== id));
  };

  // Add Staff Member
  const handleAddStaff = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!draftStaffName.trim()) return;

    const initials = draftStaffName
      .trim()
      .split(' ')
      .map((s) => s[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();

    const newStaff: StaffMember = {
      id: `staff_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      name: draftStaffName.trim(),
      role: draftStaffRole,
      email: draftStaffEmail.trim(),
      avatarInitials: initials || 'ST',
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      isOnline: true,
      isOwner: false,
    };

    setStaffList([...staffList, newStaff]);
    setDraftStaffName('');
    setDraftStaffEmail('');
  };

  const handleRemoveStaff = (id: string) => {
    setStaffList(staffList.filter((s) => s.id !== id));
  };

  const handleLoadDefaultPlayers = () => {
    const defaults = createDefaultSamplePlayers(profile.activeTeam || 'CDBS');
    setPlayers(defaults);
    setDraftNumber(defaults.length + 1);
  };

  const handleLoadDefaultStaff = () => {
    const leadName = (profile.name || '').trim().toLowerCase();
    setStaffList(
      DEFAULT_STAFF_MEMBERS.filter(
        (s) => !s.isOwner && s.name.toLowerCase() !== leadName
      )
    );
  };

  const handleNextStep = () => {
    if (step === 2) {
      const targetTeam = (profile.activeTeam || 'CDBS').trim() || 'CDBS';
      setPlayers((prev) =>
        prev.map((p) => (p.id.startsWith('ply_') ? { ...p, team: targetTeam } : p))
      );
    }
    setStep((s) => Math.min(5, s + 1));
  };

  const handleFinish = () => {
    // Generate lead coach staff record for user
    const coachName = profile.name.trim() || 'Joseph Macatangay';
    const userInitials = coachName
      .split(' ')
      .map((s) => s[0])
      .join('')
      .substring(0, 2)
      .toUpperCase();

    const leadStaff: StaffMember = {
      id: 'staff_macatangay',
      name: coachName,
      role: (profile.role as StaffRole) || 'Lead Academy Coach',
      email: profile.email || `${coachName.toLowerCase().replace(/\s+/g, '.')}@touchlinecoach.app`,
      avatarInitials: userInitials || 'JM',
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      isOnline: true,
      isOwner: true,
    };

    const finalStaff = [leadStaff, ...staffList];
    const targetTeam = (profile.activeTeam || 'CDBS').trim() || 'CDBS';
    const normalizedPlayers = players.map((p) => ({
      ...p,
      team: p.team || targetTeam,
    }));
    onComplete({ ...profile, name: coachName, activeTeam: targetTeam }, normalizedPlayers, finalStaff);
  };

  return (
    <div className="fixed inset-0 z-50 bg-black text-white flex flex-col justify-between overflow-y-auto px-4 sm:px-6 pt-[max(env(safe-area-inset-top),1.25rem)] pb-[max(env(safe-area-inset-bottom),1.25rem)]">
      {/* Header */}
      <div className="w-full max-w-xl mx-auto flex items-center justify-between py-2 border-b border-neutral-800">
        <TouchlineLogo size={36} showText subtitle="Setup Wizard" />
        <button
          onClick={onSkip}
          className="text-xs uppercase tracking-wider font-semibold text-neutral-400 hover:text-white transition-colors cursor-pointer"
        >
          Skip Setup
        </button>
      </div>

      {/* Main Card */}
      <div className="w-full max-w-xl mx-auto my-auto py-6">
        {/* Step Indicator */}
        <div className="flex items-center justify-between mb-8 px-2">
          {[
            { num: 1, label: 'Coach' },
            { num: 2, label: 'Team' },
            { num: 3, label: 'Squad' },
            { num: 4, label: 'Staff' },
            { num: 5, label: 'Review' },
          ].map((item) => (
            <div key={item.num} className="flex items-center gap-2">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black transition-colors ${
                  step === item.num
                    ? 'bg-white text-black'
                    : step > item.num
                    ? 'bg-neutral-700 text-white'
                    : 'bg-neutral-900 text-neutral-500 border border-neutral-800'
                }`}
              >
                {step > item.num ? '✓' : item.num}
              </div>
              <span
                className={`text-xs font-semibold uppercase tracking-wider hidden sm:inline ${
                  step === item.num ? 'text-white' : 'text-neutral-500'
                }`}
              >
                {item.label}
              </span>
            </div>
          ))}
        </div>

        {/* Step 1: Coach Profile */}
        {step === 1 && (
          <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                <UserCheck className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold uppercase tracking-tight">Coach Profile</h2>
                <p className="text-xs text-neutral-400">Enter your credentials for reports, live timing, and pitch-side logs</p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1">
                  Full Name
                </label>
                <input
                  type="text"
                  value={profile.name}
                  onChange={(e) => setProfile({ ...profile, name: e.target.value })}
                  placeholder="e.g. Joseph Macatangay"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-white text-sm focus:outline-none focus:border-white transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1">
                  Role / Title
                </label>
                <input
                  type="text"
                  value={profile.role}
                  onChange={(e) => setProfile({ ...profile, role: e.target.value })}
                  placeholder="e.g. Lead Academy Coach"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-white text-sm focus:outline-none focus:border-white transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1">
                  Club / Academy
                </label>
                <input
                  type="text"
                  value={profile.club}
                  onChange={(e) => setProfile({ ...profile, club: e.target.value })}
                  placeholder="e.g. CDBS"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-white text-sm focus:outline-none focus:border-white transition-colors"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1">
                  License / Accreditation
                </label>
                <input
                  type="text"
                  value={profile.licenseLevel}
                  onChange={(e) => setProfile({ ...profile, licenseLevel: e.target.value })}
                  placeholder="e.g. UEFA A / USSF National A"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-white text-sm focus:outline-none focus:border-white transition-colors"
                />
              </div>
            </div>
          </div>
        )}

        {/* Step 2: Team Setup */}
        {step === 2 && (
          <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                <Users className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold uppercase tracking-tight">Team Configuration</h2>
                <p className="text-xs text-neutral-400">Set the squad group for schedules, training sessions, and metrics</p>
              </div>
            </div>

            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-neutral-400 mb-1">
                  Primary Team / Squad
                </label>
                <input
                  type="text"
                  value={profile.activeTeam}
                  onChange={(e) => setProfile({ ...profile, activeTeam: e.target.value })}
                  placeholder="e.g. CDBS, First Team, Reserve Squad"
                  className="w-full px-3.5 py-2.5 rounded-xl bg-neutral-900 border border-neutral-800 text-white text-sm focus:outline-none focus:border-white transition-colors"
                />
              </div>

              <div className="p-4 bg-neutral-900 border border-neutral-800 rounded-xl">
                <span className="text-xs font-bold uppercase tracking-wider text-neutral-300 block mb-1">
                  Standard Position System
                </span>
                <p className="text-xs text-neutral-400 mb-3">
                  Touchline Coach standardizes players into 6 tactical categories with positional target benchmarks:
                </p>
                <div className="grid grid-cols-3 gap-2 text-center text-xs">
                  {STANDARD_POSITIONS.map((pos) => (
                    <div key={pos} className="py-2 px-2 bg-neutral-950 border border-neutral-800 rounded-lg font-bold">
                      {pos}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
        )}

        {/* Step 3: Squad Setup (Pre-loaded with 28 CDBS Default Players) */}
        {step === 3 && (
          <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-3">
                <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                  <Users className="w-5 h-5 text-white" />
                </div>
                <div>
                  <h2 className="text-xl font-bold uppercase tracking-tight">Build Your Squad</h2>
                  <p className="text-xs text-neutral-400">Default CDBS roster pre-loaded for {profile.activeTeam || 'CDBS'}</p>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setShowBulkPaste(!showBulkPaste)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-neutral-900 hover:bg-neutral-800 border border-neutral-800 text-xs font-semibold rounded-lg text-neutral-300 transition-colors cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5" /> {showBulkPaste ? 'Individual Form' : 'Bulk Paste'}
              </button>
            </div>

            {/* Default CDBS Sample Data Notice */}
            <div className="mb-4 p-2.5 bg-neutral-900/60 border border-neutral-800 rounded-xl flex items-center gap-2 text-xs text-neutral-300">
              <CheckCircle2 className="w-4 h-4 text-white shrink-0" />
              <span>
                The 28 default CDBS squad players are pre-loaded. Add, edit, paste, or clear players anytime.
              </span>
            </div>

            {/* Bulk Paste Area */}
            {showBulkPaste ? (
              <div className="mb-4 p-3.5 bg-neutral-900 border border-neutral-800 rounded-xl space-y-2">
                <label className="text-[10px] font-bold text-neutral-400 uppercase block">
                  Paste Player Roster (One per line)
                </label>
                <p className="text-[11px] text-neutral-500">
                  Format: <code>1. Player Name (GK)</code> or simply player names per line.
                </p>
                <textarea
                  rows={4}
                  value={bulkInput}
                  onChange={(e) => setBulkInput(e.target.value)}
                  placeholder={`1. Zsigmund (GK)\n5. Calix Nuñez (CM)\n9. Nathan Ayon-Ayon (ST)\n99. Rowan Limin (CB)`}
                  className="w-full px-3 py-2 bg-neutral-950 border border-neutral-800 rounded-lg text-xs font-mono text-white focus:outline-none focus:border-white"
                />
                <button
                  type="button"
                  onClick={handleProcessBulkPaste}
                  className="w-full py-2 bg-white text-black font-bold uppercase text-xs rounded-lg hover:bg-neutral-200 cursor-pointer"
                >
                  Import Pasted Players
                </button>
              </div>
            ) : (
              /* Quick Individual Add Form */
              <form onSubmit={handleAddPlayer} className="mb-4 p-3 bg-neutral-900 border border-neutral-800 rounded-xl space-y-2">
                <div className="grid grid-cols-12 gap-2">
                  <div className="col-span-2">
                    <label className="text-[10px] font-bold text-neutral-400 uppercase">#</label>
                    <input
                      type="number"
                      value={draftNumber}
                      onChange={(e) => setDraftNumber(parseInt(e.target.value, 10) || 1)}
                      className="w-full px-2 py-1.5 bg-neutral-950 border border-neutral-800 rounded-lg text-sm text-center font-bold"
                    />
                  </div>
                  <div className="col-span-6">
                    <label className="text-[10px] font-bold text-neutral-400 uppercase">Player Name</label>
                    <input
                      type="text"
                      value={draftName}
                      onChange={(e) => setDraftName(e.target.value)}
                      placeholder="e.g. Jack Grealish"
                      className="w-full px-2 py-1.5 bg-neutral-950 border border-neutral-800 rounded-lg text-sm"
                    />
                  </div>
                  <div className="col-span-4">
                    <label className="text-[10px] font-bold text-neutral-400 uppercase">Position</label>
                    <select
                      value={draftPosition}
                      onChange={(e) => setDraftPosition(e.target.value as StandardPosition)}
                      className="w-full px-2 py-1.5 bg-neutral-950 border border-neutral-800 rounded-lg text-xs font-semibold"
                    >
                      {STANDARD_POSITIONS.map((pos) => (
                        <option key={pos} value={pos}>{pos}</option>
                      ))}
                    </select>
                  </div>
                </div>
                <button
                  type="submit"
                  className="w-full py-2 bg-neutral-800 hover:bg-neutral-700 text-xs font-bold uppercase tracking-wider rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Player
                </button>
              </form>
            )}

            {/* Current Added Players Header */}
            <div className="flex items-center justify-between text-xs font-black uppercase text-neutral-400 mb-2 px-1">
              <span>Your Squad ({players.length} Players)</span>
              <div className="flex items-center gap-3">
                <button
                  type="button"
                  onClick={handleLoadDefaultPlayers}
                  className="text-[10px] text-neutral-300 hover:text-white cursor-pointer font-semibold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3 h-3" /> Load Default 28
                </button>
                {players.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setPlayers([])}
                    className="text-[10px] text-neutral-500 hover:text-white cursor-pointer font-normal underline"
                  >
                    Clear all
                  </button>
                )}
              </div>
            </div>

            {/* Current Added Players List */}
            <div className="max-h-48 overflow-y-auto space-y-1.5 pr-1">
              {players.length === 0 ? (
                <div className="text-center py-6 text-neutral-500 text-xs italic bg-neutral-900/40 rounded-xl border border-neutral-800/60">
                  No players added yet. Enter your players above to populate your squad.
                </div>
              ) : (
                players.map((p) => (
                  <div
                    key={p.id}
                    className="flex items-center justify-between p-2 bg-neutral-900/70 border border-neutral-800 rounded-lg text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="w-6 h-6 rounded-md bg-neutral-800 flex items-center justify-center font-black">
                        {p.shirtNumber}
                      </span>
                      <span className="font-semibold">{p.name}</span>
                      <span className="px-1.5 py-0.5 rounded bg-neutral-950 border border-neutral-800 text-[10px] font-bold text-neutral-400">
                        {p.position}
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => handleRemovePlayer(p.id)}
                      className="p-1 text-neutral-500 hover:text-white transition-colors cursor-pointer"
                      title="Remove player"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>
        )}

        {/* Step 4: Add Coaching Staff (Requirement: Add Staff Feature) */}
        {step === 4 && (
          <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                <Shield className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold uppercase tracking-tight">Coaching Staff</h2>
                <p className="text-xs text-neutral-400">Default staff pre-loaded (Joseph Macatangay, Oliver Nunag, Raj Regaspi)</p>
              </div>
            </div>

            {/* Quick Add Staff Form */}
            <form onSubmit={handleAddStaff} className="mb-4 p-3 bg-neutral-900 border border-neutral-800 rounded-xl space-y-2.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                <div>
                  <label className="text-[10px] font-bold text-neutral-400 uppercase block mb-1">Staff Member Name</label>
                  <input
                    type="text"
                    value={draftStaffName}
                    onChange={(e) => setDraftStaffName(e.target.value)}
                    placeholder="e.g. Oliver Nunag"
                    className="w-full px-2.5 py-1.5 bg-neutral-950 border border-neutral-800 rounded-lg text-xs"
                  />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-neutral-400 uppercase block mb-1">Coaching Role</label>
                  <select
                    value={draftStaffRole}
                    onChange={(e) => setDraftStaffRole(e.target.value as StaffRole)}
                    className="w-full px-2.5 py-1.5 bg-neutral-950 border border-neutral-800 rounded-lg text-xs font-semibold"
                  >
                    <option value="Assistant Coach">Assistant Coach</option>
                    <option value="Fitness & Conditioning Trainer">Fitness & Conditioning Trainer</option>
                    <option value="Goalkeeper Coach">Goalkeeper Coach</option>
                    <option value="Club Physiotherapist">Club Physiotherapist</option>
                    <option value="Sports Scientist / Analyst">Sports Scientist / Analyst</option>
                    <option value="Performance Coach">Performance Coach</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="text-[10px] font-bold text-neutral-400 uppercase block mb-1">Email / Invite (Optional)</label>
                <input
                  type="email"
                  value={draftStaffEmail}
                  onChange={(e) => setDraftStaffEmail(e.target.value)}
                  placeholder="e.g. trainer@club.com"
                  className="w-full px-2.5 py-1.5 bg-neutral-950 border border-neutral-800 rounded-lg text-xs"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 bg-neutral-800 hover:bg-neutral-700 text-xs font-bold uppercase tracking-wider rounded-lg flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-3.5 h-3.5" /> Add Staff Member
              </button>
            </form>

            {/* Staff List Header */}
            <div className="flex items-center justify-between text-[10px] font-black uppercase text-neutral-400 mb-2 px-1">
              <span>Staff Roster ({staffList.length + 1} Members)</span>
              <button
                type="button"
                onClick={handleLoadDefaultStaff}
                className="text-[10px] text-neutral-300 hover:text-white cursor-pointer font-semibold inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" /> Reset Default Staff
              </button>
            </div>

            {/* Staff List */}
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {/* Creator / Lead Coach */}
              <div className="flex items-center justify-between p-2.5 bg-neutral-900 border border-neutral-800 rounded-xl text-xs">
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-lg bg-white text-black font-mono font-black flex items-center justify-center text-[10px]">
                    {profile.name.substring(0, 2).toUpperCase() || 'HC'}
                  </div>
                  <div>
                    <div className="font-bold flex items-center gap-1.5">
                      <span>{profile.name || 'Head Coach'}</span>
                      <span className="text-[9px] font-black px-1.5 py-0.5 rounded-sm bg-white text-black">YOU / OWNER</span>
                    </div>
                    <div className="text-[10px] text-neutral-400">{profile.role || 'Lead Academy Coach'}</div>
                  </div>
                </div>
              </div>

              {/* Additional Staff Members */}
              {staffList.map((st) => (
                <div
                  key={st.id}
                  className="flex items-center justify-between p-2.5 bg-neutral-900/60 border border-neutral-800 rounded-xl text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-lg bg-neutral-800 text-white font-mono font-bold flex items-center justify-center text-[10px]">
                      {st.avatarInitials}
                    </div>
                    <div>
                      <div className="font-bold text-white">{st.name}</div>
                      <div className="text-[10px] text-neutral-400">{st.role}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleRemoveStaff(st.id)}
                    className="p-1 text-neutral-500 hover:text-white transition-colors cursor-pointer"
                    title="Remove staff member"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Step 5: Review & Initialize */}
        {step === 5 && (
          <div className="bg-neutral-950 border border-neutral-800 rounded-2xl p-6 shadow-xl">
            <div className="flex items-center gap-3 mb-4">
              <div className="p-2.5 rounded-xl bg-neutral-900 border border-neutral-800">
                <CheckCircle className="w-5 h-5 text-white" />
              </div>
              <div>
                <h2 className="text-xl font-bold uppercase tracking-tight">Review & Initialize</h2>
                <p className="text-xs text-neutral-400">Your profile and custom squad are ready to launch</p>
              </div>
            </div>

            <div className="p-4 bg-neutral-900 border border-neutral-800 rounded-xl text-xs space-y-2 mb-4">
              <div className="flex justify-between border-b border-neutral-800 pb-2">
                <span className="text-neutral-400">Head Coach:</span>
                <span className="font-bold text-white">{profile.name}</span>
              </div>
              <div className="flex justify-between border-b border-neutral-800 pb-2">
                <span className="text-neutral-400">Club & Team:</span>
                <span className="font-bold text-white">{profile.club} ({profile.activeTeam})</span>
              </div>
              <div className="flex justify-between border-b border-neutral-800 pb-2">
                <span className="text-neutral-400">Squad Roster:</span>
                <span className="font-bold text-white">{players.length} players ready</span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-400">Coaching Staff:</span>
                <span className="font-bold text-white">{staffList.length + 1} staff members</span>
              </div>
            </div>

            <div className="p-3 bg-neutral-900/50 border border-neutral-800 rounded-xl text-xs text-neutral-400 leading-normal flex items-start gap-2.5">
              <Database className="w-4 h-4 text-white shrink-0 mt-0.5" />
              <span>
                <strong className="text-white">Online Database:</strong> A dedicated cloud database will be initialized for <strong>{profile.name}</strong> with your <strong>{players.length}</strong> squad players and <strong>{staffList.length + 1}</strong> coaching staff members.
              </span>
            </div>
          </div>
        )}

        {/* Wizard Controls */}
        <div className="flex items-center justify-between mt-6">
          {step > 1 ? (
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={() => setStep(step - 1)}
              className="px-4 py-2.5 rounded-xl border border-neutral-800 bg-neutral-900 text-xs font-bold uppercase tracking-wider text-neutral-300 hover:text-white transition-colors flex items-center gap-1.5 cursor-pointer"
            >
              <ChevronLeft className="w-4 h-4" /> Back
            </motion.button>
          ) : (
            <div />
          )}

          {step < 5 ? (
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={handleNextStep}
              className="px-6 py-2.5 rounded-xl bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 transition-colors flex items-center gap-1.5 cursor-pointer ml-auto shadow-sm"
            >
              Next <ChevronRight className="w-4 h-4" />
            </motion.button>
          ) : (
            <motion.button
              whileTap={{ scale: 0.95 }}
              onClick={handleFinish}
              className="px-6 py-2.5 rounded-xl bg-white text-black text-xs font-bold uppercase tracking-wider hover:bg-neutral-200 transition-colors flex items-center gap-1.5 cursor-pointer ml-auto shadow-sm"
            >
              Initialize Profile & Start Coaching <CheckCircle className="w-4 h-4" />
            </motion.button>
          )}
        </div>
      </div>

      {/* Footer */}
      <div className="w-full text-center py-2 text-[11px] text-neutral-600 uppercase tracking-widest">
        Touchline Coach System • Built for Apple iOS & Android
      </div>
    </div>
  );
};
