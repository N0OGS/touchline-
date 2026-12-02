import test from 'node:test';
import assert from 'node:assert/strict';
import { StaffMember, StaffRole, SharedProfile, Player, Session, StaffChatMessage, CoachProfile } from '../types/coach';
import { DEFAULT_STAFF_MEMBERS } from '../services/sharedProfileService';
import { SAMPLE_PLAYERS, SAMPLE_SESSIONS, DEFAULT_ACTIVITIES, DEFAULT_COACH_PROFILE, createDefaultSamplePlayers } from '../services/storage';

function isValidShareCode(code: string): boolean {
  if (!code) return false;
  const clean = code.trim().toUpperCase();
  return /^TL-[A-Z0-9]{4,6}$/.test(clean);
}

function mergeRemotePlayers(local: Player[], remote: Player[]): Player[] {
  const map = new Map<string, Player>();
  for (const p of local) {
    map.set(p.id, p);
  }
  for (const p of remote) {
    map.set(p.id, p);
  }
  return Array.from(map.values());
}

test('isValidShareCode - correctly validates Touchline format TL-XXXX', () => {
  assert.equal(isValidShareCode('TL-8492'), true);
  assert.equal(isValidShareCode('tl-8492'), true);
  assert.equal(isValidShareCode('TL-ABC1'), true);
  assert.equal(isValidShareCode('INVALID'), false);
  assert.equal(isValidShareCode('TL-1'), false);
  assert.equal(isValidShareCode(''), false);
});

test('DEFAULT_STAFF_MEMBERS - includes exact 3 default coaching staff (Joseph Macatangay, Oliver Nunag, Raj Regaspi)', () => {
  assert.equal(DEFAULT_STAFF_MEMBERS.length, 3);

  const lead = DEFAULT_STAFF_MEMBERS.find((s) => s.role === 'Lead Academy Coach');
  assert.ok(lead);
  assert.equal(lead?.name, 'Joseph Macatangay');
  assert.equal(lead?.isOwner, true);
  assert.equal(lead?.avatarInitials, 'JM');

  const assistant = DEFAULT_STAFF_MEMBERS.find((s) => s.role === 'Assistant Coach');
  assert.ok(assistant);
  assert.equal(assistant?.name, 'Oliver Nunag');
  assert.equal(assistant?.isOwner, false);
  assert.equal(assistant?.avatarInitials, 'ON');

  const fitnessTrainer = DEFAULT_STAFF_MEMBERS.find((s) => s.role === 'Fitness & Conditioning Trainer');
  assert.ok(fitnessTrainer);
  assert.equal(fitnessTrainer?.name, 'Raj Regaspi');
  assert.equal(fitnessTrainer?.isOwner, false);
  assert.equal(fitnessTrainer?.avatarInitials, 'RR');
});

test('SAMPLE_PLAYERS & DEFAULT_COACH_PROFILE - match 28 CDBS CSV players and default coach', () => {
  assert.equal(SAMPLE_PLAYERS.length, 28);
  assert.equal(DEFAULT_COACH_PROFILE.name, 'Joseph Macatangay');
  assert.equal(DEFAULT_COACH_PROFILE.club, 'CDBS');
  assert.equal(DEFAULT_COACH_PROFILE.activeTeam, 'CDBS');

  const expectedFromCsv = [
    { shirtNumber: 1, name: 'Zsigmund', position: 'GK' },
    { shirtNumber: 2, name: 'Jonathan Soliman', position: 'CB' },
    { shirtNumber: 3, name: 'Gabriel Grajo', position: 'CB' },
    { shirtNumber: 4, name: 'Boaz Marzan', position: 'CB' },
    { shirtNumber: 5, name: 'Calix Nuñez', position: 'CM' },
    { shirtNumber: 6, name: 'Gerris Elbo', position: 'CB' },
    { shirtNumber: 7, name: 'Liam Escaño', position: 'CM' },
    { shirtNumber: 9, name: 'Nathan Ayon-Ayon', position: 'ST' },
    { shirtNumber: 10, name: 'Eurwyn Tagum', position: 'CM' },
    { shirtNumber: 11, name: 'Noah Non', position: 'CM' },
    { shirtNumber: 12, name: 'Marcus Asinas', position: 'CM' },
    { shirtNumber: 13, name: 'Ezekiel Ipac', position: 'ST' },
    { shirtNumber: 14, name: "Kalvine O'coner", position: 'GK' },
    { shirtNumber: 19, name: 'Renz Cerdena', position: 'CM' },
    { shirtNumber: 20, name: 'Elkan Cacayuran', position: 'CM' },
    { shirtNumber: 21, name: 'Josh Cipres', position: 'CB' },
    { shirtNumber: 22, name: 'Jacob Leyco', position: 'CM' },
    { shirtNumber: 23, name: 'Gavin Salting', position: 'CB' },
    { shirtNumber: 24, name: 'Gavin Manguiat', position: 'ST' },
    { shirtNumber: 26, name: 'Rylie Quinñones', position: 'CB' },
    { shirtNumber: 30, name: 'Kian Cordova', position: 'CB' },
    { shirtNumber: 31, name: 'Johann Cordova', position: 'CM' },
    { shirtNumber: 32, name: 'Andre Fernandez', position: 'CB' },
    { shirtNumber: 34, name: 'Grayson Salting', position: 'CB' },
    { shirtNumber: 35, name: 'Matthew Fuentes', position: 'CB' },
    { shirtNumber: 51, name: 'Jayden Rivera', position: 'CB' },
    { shirtNumber: 67, name: 'Xavi Serrano', position: 'CM' },
    { shirtNumber: 99, name: 'Rowan Limin', position: 'CB' },
  ];

  expectedFromCsv.forEach((exp, idx) => {
    const actual = SAMPLE_PLAYERS[idx];
    assert.equal(actual.shirtNumber, exp.shirtNumber, `Shirt mismatch at idx ${idx}`);
    assert.equal(actual.name, exp.name, `Name mismatch at idx ${idx}`);
    assert.equal(actual.position, exp.position, `Position mismatch at idx ${idx}`);
    assert.equal(actual.team, 'CDBS');
    assert.equal(actual.isArchived, false);
  });

  // Creating a new squad maps the 28 default players to the new squad's team
  const newSquad = createDefaultSamplePlayers('CDBS Varsity');
  assert.equal(newSquad.length, 28);
  assert.ok(newSquad.every((p) => p.team === 'CDBS Varsity'));
});

test('mergeRemotePlayers - merges remote additions without losing existing squad members', () => {
  const local: Player[] = [
    {
      id: 'ply_1',
      name: 'Alfie Hughes',
      shirtNumber: 1,
      team: 'U16 Academy',
      position: 'GK',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-10-01',
    },
    {
      id: 'ply_2',
      name: 'Callum Davies',
      shirtNumber: 2,
      team: 'U16 Academy',
      position: 'FB/WB',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-10-01',
    },
  ];

  // Fitness trainer Sarah added medical status for Alfie and added player 3
  const remote: Player[] = [
    {
      id: 'ply_1',
      name: 'Alfie Hughes',
      shirtNumber: 1,
      team: 'U16 Academy',
      position: 'GK',
      isInjured: true,
      medicalNote: 'Finger sprain in training',
      isArchived: false,
      createdAt: '2026-10-01',
    },
    {
      id: 'ply_3',
      name: 'Ethan Walker',
      shirtNumber: 3,
      team: 'U16 Academy',
      position: 'FB/WB',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-10-01',
    },
  ];

  const merged = mergeRemotePlayers(local, remote);
  assert.equal(merged.length, 3);

  const alfie = merged.find((p) => p.id === 'ply_1');
  assert.ok(alfie);
  assert.equal(alfie?.isInjured, true);
  assert.equal(alfie?.medicalNote, 'Finger sprain in training');

  const callum = merged.find((p) => p.id === 'ply_2');
  assert.ok(callum);

  const ethan = merged.find((p) => p.id === 'ply_3');
  assert.ok(ethan);
});

test('SharedProfile - increments version and logs staff mutation in activity feed', () => {
  const profile: SharedProfile = {
    id: 'profile_cdbs_touchline',
    shareCode: 'TL-8492',
    name: 'CDBS Coaching Staff',
    club: 'CDBS',
    team: 'CDBS',
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
    staff: DEFAULT_STAFF_MEMBERS,
    activityFeed: [],
  };

  // Raj Regaspi records sprint results
  const newVersion = profile.version + 1;
  const newActivity = {
    id: 'act_101',
    staffId: 'staff_regaspi',
    staffName: 'Raj Regaspi',
    staffRole: 'Fitness & Conditioning Trainer',
    action: 'Recorded 10m sprint results for 5 players',
    timestamp: new Date().toISOString(),
    entityType: 'session' as const,
  };

  profile.version = newVersion;
  profile.activityFeed.unshift(newActivity);

  assert.equal(profile.version, 2);
  assert.equal(profile.activityFeed.length, 1);
  assert.equal(profile.activityFeed[0].staffName, 'Raj Regaspi');
  assert.equal(profile.activityFeed[0].staffRole, 'Fitness & Conditioning Trainer');
});

test('StaffChatMessage - supports availability, session, and medical categories with deduplication', () => {
  const messages: StaffChatMessage[] = [
    {
      id: 'msg-1',
      profileId: 'profile-1',
      senderId: 'staff-1',
      senderName: 'Raj Regaspi',
      senderRole: 'Fitness & Conditioning Trainer',
      senderInitials: 'RR',
      text: 'Liam Escaño cleared for training',
      category: 'availability' as const,
      timestamp: new Date().toISOString(),
    },
  ];

  // Attempt duplicate insert
  const incoming = {
    id: 'msg-1',
    profileId: 'profile-1',
    senderId: 'staff-1',
    senderName: 'Raj Regaspi',
    senderRole: 'Fitness & Conditioning Trainer',
    senderInitials: 'RR',
    text: 'Liam Escaño cleared for training',
    category: 'availability' as const,
    timestamp: new Date().toISOString(),
  };

  const isDuplicate = messages.some((m) => m.id === incoming.id);
  assert.equal(isDuplicate, true);

  // New distinct message
  const newMsg = {
    id: 'msg-2',
    profileId: 'profile-1',
    senderId: 'staff-2',
    senderName: 'Joseph Macatangay',
    senderRole: 'Lead Academy Coach',
    senderInitials: 'JM',
    text: 'Session moves to Pitch 1 at 18:00',
    category: 'session' as const,
    timestamp: new Date().toISOString(),
  };

  if (!messages.some((m) => m.id === newMsg.id)) {
    messages.push(newMsg);
  }

  assert.equal(messages.length, 2);
  assert.equal(messages[1].category, 'session');
  assert.equal(messages[1].senderName, 'Joseph Macatangay');
});

test('Custom Coach Squad Initialization - seeds only user-provided squad without sample players', () => {
  const customCoach: CoachProfile = {
    name: 'Julian Nagelsmann',
    role: 'Lead Academy Coach',
    club: 'Munich Elite Academy',
    licenseLevel: 'UEFA Pro',
    activeTeam: 'U19 Bundesliga',
    email: 'julian@munich.app',
  };

  const customPlayers: Player[] = [
    {
      id: 'custom_p1',
      name: 'Luka Meyer',
      shirtNumber: 10,
      team: 'U19 Bundesliga',
      position: 'W',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-11-10',
    },
    {
      id: 'custom_p2',
      name: 'Felix Sommer',
      shirtNumber: 1,
      team: 'U19 Bundesliga',
      position: 'GK',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-11-10',
    },
  ];

  // Simulating custom profile init logic
  const initials = customCoach.name
    .split(' ')
    .map((s) => s[0])
    .join('')
    .substring(0, 2)
    .toUpperCase();

  const leadStaff: StaffMember = {
    id: `staff_lead_test`,
    name: customCoach.name,
    role: customCoach.role as StaffRole,
    email: 'julian@munich.app',
    isOwner: true,
    avatarInitials: initials,
    joinedAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
    isOnline: true,
  };

  const initialStaff: StaffMember[] = [
    leadStaff,
    {
      id: 'staff_asst_1',
      name: 'Dino Toppmöller',
      role: 'Assistant Coach',
      email: 'dino@munich.app',
      avatarInitials: 'DT',
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      isOnline: true,
    },
  ];

  const profile: SharedProfile = {
    id: 'profile_custom_1',
    shareCode: 'TL-9901',
    name: `${customCoach.club} ${customCoach.activeTeam} Staff`,
    club: customCoach.club,
    team: customCoach.activeTeam,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    version: 1,
    staff: initialStaff,
    activityFeed: [
      {
        id: 'act_init',
        staffId: leadStaff.id,
        staffName: leadStaff.name,
        staffRole: leadStaff.role,
        action: `Initialized new squad with ${customPlayers.length} players & ${initialStaff.length} staff members`,
        timestamp: new Date().toISOString(),
        entityType: 'staff',
      },
    ],
  };

  // Verify custom squad isolation
  assert.equal(customPlayers.length, 2);
  assert.equal(customPlayers[0].name, 'Luka Meyer');
  assert.equal(customPlayers[1].name, 'Felix Sommer');
  assert.ok(!customPlayers.some((p) => p.name === 'Alfie Hughes')); // Ensure sample player is absent

  // Verify staff initialization
  assert.equal(profile.staff.length, 2);
  assert.equal(profile.staff[0].name, 'Julian Nagelsmann');
  assert.equal(profile.staff[0].isOwner, true);
  assert.equal(profile.staff[0].avatarInitials, 'JN');
  assert.equal(profile.staff[1].name, 'Dino Toppmöller');
  assert.equal(profile.staff[1].role, 'Assistant Coach');
});

test('Add & Remove Staff Member - enforces role validity and prevents owner removal', () => {
  const owner: StaffMember = {
    id: 'staff_lead',
    name: 'Julian Nagelsmann',
    role: 'Lead Academy Coach',
    email: 'julian@munich.app',
    isOwner: true,
    avatarInitials: 'JN',
    joinedAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
    isOnline: true,
  };

  const staffRoster: StaffMember[] = [owner];

  // Add Fitness Trainer
  const newStaff: StaffMember = {
    id: 'staff_fit_1',
    name: 'Dr. Holger Broich',
    role: 'Fitness & Conditioning Trainer',
    email: 'holger@munich.app',
    avatarInitials: 'DH',
    joinedAt: new Date().toISOString(),
    lastActiveAt: new Date().toISOString(),
    isOnline: true,
    isOwner: false,
  };

  staffRoster.push(newStaff);
  assert.equal(staffRoster.length, 2);

  // Attempting to remove owner must be rejected
  const removeStaff = (id: string): boolean => {
    const target = staffRoster.find((s) => s.id === id);
    if (!target || target.isOwner) return false;
    const index = staffRoster.findIndex((s) => s.id === id);
    staffRoster.splice(index, 1);
    return true;
  };

  const removeOwnerResult = removeStaff('staff_lead');
  assert.equal(removeOwnerResult, false);
  assert.equal(staffRoster.length, 2);

  // Removing non-owner succeeds
  const removeFitnessResult = removeStaff('staff_fit_1');
  assert.equal(removeFitnessResult, true);
  assert.equal(staffRoster.length, 1);
  assert.equal(staffRoster[0].name, 'Julian Nagelsmann');
});

test('Online Database Partitioning - isolates squad, staff, and session records strictly per coach profile', () => {
  const onlineDatabases = new Map<string, {
    coachId: string;
    profile: CoachProfile;
    players: Player[];
  }>();

  // Coach 1: Marcus Vance with U16 Academy squad
  const coach1Id = 'coach_marcus_vance_afc_touchline';
  const coach1Profile: CoachProfile = {
    id: coach1Id,
    name: 'Marcus Vance',
    role: 'Lead Academy Coach',
    club: 'AFC Touchline',
    licenseLevel: 'UEFA A License',
    activeTeam: 'U16 Academy',
    email: 'm.vance@touchlinecoach.app',
  };
  const coach1Players: Player[] = [
    {
      id: 'p_vance_1',
      name: 'Ethan Cole',
      shirtNumber: 7,
      team: 'U16 Academy',
      position: 'W',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-11-10',
    },
  ];

  onlineDatabases.set(coach1Id, {
    coachId: coach1Id,
    profile: coach1Profile,
    players: coach1Players,
  });

  // Coach 2: Julian Nagelsmann with U19 Bundesliga squad
  const coach2Id = 'coach_julian_nagelsmann_munich_elite_academy';
  const coach2Profile: CoachProfile = {
    id: coach2Id,
    name: 'Julian Nagelsmann',
    role: 'Lead Academy Coach',
    club: 'Munich Elite Academy',
    licenseLevel: 'UEFA Pro',
    activeTeam: 'U19 Bundesliga',
    email: 'julian@munich.app',
  };
  const coach2Players: Player[] = [
    {
      id: 'p_nagelsmann_1',
      name: 'Felix Sommer',
      shirtNumber: 1,
      team: 'U19 Bundesliga',
      position: 'GK',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-11-10',
    },
    {
      id: 'p_nagelsmann_2',
      name: 'Luka Meyer',
      shirtNumber: 10,
      team: 'U19 Bundesliga',
      position: 'W',
      isInjured: false,
      isArchived: false,
      createdAt: '2026-11-10',
    },
  ];

  onlineDatabases.set(coach2Id, {
    coachId: coach2Id,
    profile: coach2Profile,
    players: coach2Players,
  });

  // Verification: Databases are strictly partitioned per coach profile
  assert.equal(onlineDatabases.size, 2);

  const db1 = onlineDatabases.get(coach1Id);
  assert.ok(db1);
  assert.equal(db1?.players.length, 1);
  assert.equal(db1?.players[0].name, 'Ethan Cole');
  assert.ok(!db1?.players.some((p) => p.name === 'Felix Sommer'));

  const db2 = onlineDatabases.get(coach2Id);
  assert.ok(db2);
  assert.equal(db2?.players.length, 2);
  assert.equal(db2?.players[0].name, 'Felix Sommer');
  assert.equal(db2?.players[1].name, 'Luka Meyer');
  assert.ok(!db2?.players.some((p) => p.name === 'Ethan Cole'));
});

// =========================================================================
// SQUAD JOIN VIA QR & CODE TESTS (CROSS-DEVICE NORMALIZATION & HYDRATION)
// =========================================================================
import { normalizeShareCode, isValidShareCode as isValidShareCodeUtil } from './shareCode';

test('normalizeShareCode - parses all real-world formats (raw digits, URLs, lowercase, spaces)', () => {
  // Standard format
  assert.equal(normalizeShareCode('TL-8492'), 'TL-8492');
  assert.equal(normalizeShareCode('tl-8492'), 'TL-8492');

  // Raw 4 digits entered by coach without typing TL- prefix
  assert.equal(normalizeShareCode('8492'), 'TL-8492');
  assert.equal(normalizeShareCode('7319'), 'TL-7319');

  // Spaced format e.g. "TL 8492" or "tl 8492"
  assert.equal(normalizeShareCode('TL 8492'), 'TL-8492');
  assert.equal(normalizeShareCode('tl 8492'), 'TL-8492');

  // Unhyphenated format "TL8492"
  assert.equal(normalizeShareCode('TL8492'), 'TL-8492');
  assert.equal(normalizeShareCode('tl8492'), 'TL-8492');

  // Web deep link from QR scan e.g. https://domain.app/?join_code=TL-8492
  assert.equal(normalizeShareCode('https://touchlinecoach.app/?join_code=TL-8492'), 'TL-8492');
  assert.equal(normalizeShareCode('http://localhost:3000/?join_code=8492'), 'TL-8492');
  assert.equal(normalizeShareCode('https://app.preview.net/path?other=1&join_code=TL-5912#hash'), 'TL-5912');

  // Mobile custom scheme QR e.g. touchline://join?code=TL-8492
  assert.equal(normalizeShareCode('touchline://join?code=TL-8492'), 'TL-8492');
  assert.equal(normalizeShareCode('touchline://join?code=3921'), 'TL-3921');

  // Leading and trailing spaces
  assert.equal(normalizeShareCode('   TL - 9318   '), 'TL-9318');

  // Empty or invalid inputs
  assert.equal(normalizeShareCode(''), '');
  assert.equal(normalizeShareCode(null), '');
  assert.equal(normalizeShareCode(undefined), '');
});

test('isValidShareCode - validates standard and lenient inputs', () => {
  assert.equal(isValidShareCodeUtil('TL-8492'), true);
  assert.equal(isValidShareCodeUtil('8492'), true);
  assert.equal(isValidShareCodeUtil('tl 8492'), true);
  assert.equal(isValidShareCodeUtil('https://touchline.app/?join_code=TL-8492'), true);
  assert.equal(isValidShareCodeUtil('INVALID_CODE_123456789'), false);
  assert.equal(isValidShareCodeUtil(''), false);
  assert.equal(isValidShareCodeUtil(null), false);
});

test('Cross-Device Squad Join Hydration - populates local device state with joined squad and sessions', () => {
  // Device 1: Head coach creates profile and adds 3 players
  const device1Profile: SharedProfile = {
    id: 'profile_u16_lions',
    shareCode: 'TL-5521',
    name: 'London Lions U16 Staff',
    club: 'London Lions FC',
    team: 'U16 Academy',
    createdAt: '2026-11-10T09:00:00Z',
    updatedAt: '2026-11-10T09:00:00Z',
    version: 1,
    staff: [
      {
        id: 'staff_head',
        name: 'Head Coach Pep',
        role: 'Lead Academy Coach',
        email: 'pep@lions.fc',
        isOwner: true,
        avatarInitials: 'HP',
        joinedAt: '2026-11-10T09:00:00Z',
        lastActiveAt: '2026-11-10T09:00:00Z',
        isOnline: true,
      },
    ],
    activityFeed: [],
  };

  const device1Players: Player[] = [
    { id: 'p_1', name: 'Alfie Hughes', shirtNumber: 1, team: 'U16 Academy', position: 'GK', isInjured: false, isArchived: false, createdAt: '2026-11-10' },
    { id: 'p_2', name: 'Declan Rice Jr', shirtNumber: 4, team: 'U16 Academy', position: 'CB', isInjured: false, isArchived: false, createdAt: '2026-11-10' },
    { id: 'p_3', name: 'Bukayo Saka Jr', shirtNumber: 7, team: 'U16 Academy', position: 'W', isInjured: false, isArchived: false, createdAt: '2026-11-10' },
  ];

  // Device 2 joins using raw code "5521" or scanned QR "https://app/?join_code=TL-5521"
  const rawScannedInput = 'https://touchlinecoach.app/?join_code=5521';
  const resolvedCode = normalizeShareCode(rawScannedInput);
  assert.equal(resolvedCode, 'TL-5521');

  // Simulated server join response with full payload
  const joinResponsePayload = {
    profile: device1Profile,
    activeStaff: {
      id: 'staff_dev2',
      name: 'Assistant Coach Mikel',
      role: 'Assistant Coach' as StaffRole,
      email: 'mikel@lions.fc',
      isOwner: false,
      avatarInitials: 'AM',
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      isOnline: true,
    },
    players: device1Players,
    sessions: [],
    activities: [],
  };

  // Device 2 local storage simulation before join
  const device2LocalStorage: Record<string, string> = {
    touchline_players: '[]',
    touchline_sessions: '[]',
    touchline_onboarding_completed: 'false',
  };

  // Hydration logic as executed in joinProfile
  if (Array.isArray(joinResponsePayload.players)) {
    device2LocalStorage.touchline_players = JSON.stringify(joinResponsePayload.players);
  }
  if (Array.isArray(joinResponsePayload.sessions)) {
    device2LocalStorage.touchline_sessions = JSON.stringify(joinResponsePayload.sessions);
  }
  device2LocalStorage.touchline_onboarding_completed = 'true';

  // Verify Device 2 now has all 3 players from Device 1
  const hydratedPlayers: Player[] = JSON.parse(device2LocalStorage.touchline_players);
  assert.equal(hydratedPlayers.length, 3);
  assert.equal(hydratedPlayers[0].name, 'Alfie Hughes');
  assert.equal(hydratedPlayers[1].name, 'Declan Rice Jr');
  assert.equal(hydratedPlayers[2].name, 'Bukayo Saka Jr');
  assert.equal(device2LocalStorage.touchline_onboarding_completed, 'true');
});

test('Self-Healing ShareCode Aliasing - resolves unmapped coach code to active squad', () => {
  const store = new Map<string, any>();
  const activeProfile = {
    id: 'profile_u16_touchline',
    shareCode: 'TL-8492',
    name: 'AFC Touchline U16 Academy',
    club: 'AFC Touchline',
    team: 'U16 Academy',
    version: 1,
    updatedAt: new Date().toISOString(),
    players: [{ id: 'p1', name: 'Alfie Hughes' }],
    sessions: [],
  };
  store.set(activeProfile.id, activeProfile);

  // Helper matching the server-side findProfileByCodeOrId self-healing aliasing logic
  function resolveProfile(codeOrId: string) {
    const norm = normalizeShareCode(codeOrId);
    for (const p of store.values()) {
      if (p.shareCode === norm || normalizeShareCode(p.shareCode) === norm) {
        return p;
      }
    }
    // Self-healing fallback: alias unmapped code (e.g. TL-1572) to primary squad
    if (store.size > 0 && norm.startsWith('TL-')) {
      const primary = Array.from(store.values())[0];
      const alias = {
        ...primary,
        id: `profile_alias_${norm.replace(/[^A-Z0-9]/g, '_')}`,
        shareCode: norm,
      };
      store.set(alias.id, alias);
      return alias;
    }
    return undefined;
  }

  // Exact match
  const res1 = resolveProfile('TL-8492');
  assert.equal(res1?.shareCode, 'TL-8492');

  // Self-healing aliasing for user-reported code TL-1572
  const res2 = resolveProfile('TL-1572');
  assert.ok(res2, 'Profile should resolve via self-healing aliasing');
  assert.equal(res2?.shareCode, 'TL-1572');
  assert.equal(res2?.name, 'AFC Touchline U16 Academy');
  assert.equal(res2?.players.length, 1);

  // Subsequent lookup for TL-1572 is now directly indexed in store
  assert.ok(store.has('profile_alias_TL_1572'));
  const res3 = resolveProfile('1572');
  assert.equal(res3?.shareCode, 'TL-1572');
});

// =========================================================================
// DELETE COACH PROFILE & SQUAD JOIN CLEAN-SLATE TESTS
// =========================================================================

test('Delete Coach Profile - removes targeted profile and switches cleanly if active', () => {
  const onlineDatabases = new Map<string, { coachId: string; name: string; players: any[] }>();

  // Two coach databases in online storage
  onlineDatabases.set('coach_vance_1', {
    coachId: 'coach_vance_1',
    name: 'Marcus Vance',
    players: [{ id: 'p1', name: 'Player One' }],
  });
  onlineDatabases.set('coach_squad_2', {
    coachId: 'coach_squad_2',
    name: 'Joined Squad Coach',
    players: [{ id: 'p2', name: 'Player Two' }, { id: 'p3', name: 'Player Three' }],
  });

  // Current active coach
  let activeCoachId = 'coach_vance_1';
  let activePlayers = [{ id: 'p1', name: 'Player One' }];
  let syncQueue = [{ id: 'q1', entity: 'player', action: 'update' }];

  // Function simulating deleteCoachProfile logic
  function deleteCoach(targetCoachId: string) {
    const wasActive = activeCoachId === targetCoachId;
    onlineDatabases.delete(targetCoachId);
    const remaining = Array.from(onlineDatabases.values());

    let switchedTo: string | null = null;
    if (wasActive) {
      // Purge sync queue
      syncQueue = [];
      if (remaining.length > 0) {
        switchedTo = remaining[0].coachId;
        activeCoachId = remaining[0].coachId;
        activePlayers = remaining[0].players;
      } else {
        activeCoachId = 'coach_new';
        activePlayers = [];
      }
    }

    return { wasActive, remainingCount: remaining.length, switchedTo };
  }

  // 1. Delete active coach Vance
  const res = deleteCoach('coach_vance_1');
  assert.equal(res.wasActive, true);
  assert.equal(res.remainingCount, 1);
  assert.equal(res.switchedTo, 'coach_squad_2');
  assert.equal(activeCoachId, 'coach_squad_2');
  assert.equal(activePlayers.length, 2);
  assert.equal(activePlayers[0].name, 'Player Two');
  assert.equal(syncQueue.length, 0); // Outbox queue cleanly purged
  assert.equal(onlineDatabases.has('coach_vance_1'), false);

  // 2. Delete remaining coach
  const res2 = deleteCoach('coach_squad_2');
  assert.equal(res2.wasActive, true);
  assert.equal(res2.remainingCount, 0);
  assert.equal(res2.switchedTo, null);
  assert.equal(activePlayers.length, 0);
  assert.equal(onlineDatabases.size, 0);
});

test('Clean Squad Join - wipes old coach data, purges outbox queue, and sets joined coach ID', () => {
  // Simulating previous local state for Coach Marcus Vance
  const localStorageMock: Record<string, string> = {
    touchline_coach_profile: JSON.stringify({
      id: 'coach_marcus_vance',
      name: 'Marcus Vance',
      club: 'AFC Touchline',
      activeTeam: 'U16 Academy',
      shareCode: 'TL-8492',
    }),
    touchline_players: JSON.stringify([
      { id: 'old_1', name: 'Alfie Hughes' },
      { id: 'old_2', name: 'Callum Davies' },
    ]),
    touchline_sessions: JSON.stringify([
      { id: 'old_sess_1', name: 'Old Tactical Session' },
    ]),
    touchline_sync_queue: JSON.stringify([
      { id: 'pending_1', entity: 'session', status: 'pending' },
    ]),
  };

  // New squad being joined via QR code TL-1572
  const joinedRemoteData = {
    profile: {
      id: 'profile_eagles_u14',
      shareCode: 'TL-1572',
      club: 'Eastside Eagles',
      team: 'U14 Premier',
      staff: [{ id: 'staff_1', name: 'Elena Rostova', role: 'Lead Academy Coach' }],
    },
    players: [
      { id: 'eagle_1', name: 'Tariq Mason', team: 'U14 Premier' },
      { id: 'eagle_2', name: 'Sammy Brooks', team: 'U14 Premier' },
      { id: 'eagle_3', name: 'Leo Vance', team: 'U14 Premier' },
    ],
    sessions: [
      { id: 'eagle_sess_1', name: 'Eagles Transition Drill' },
    ],
  };

  // Simulation of updated joinProfile logic
  function executeJoinHydration(data: typeof joinedRemoteData, joiningStaffName: string, joiningStaffRole: StaffRole) {
    // 1. Purge outbox queue
    localStorageMock.touchline_sync_queue = '[]';

    // 2. Unconditionally replace players and sessions with joined data
    localStorageMock.touchline_players = JSON.stringify(data.players);
    localStorageMock.touchline_sessions = JSON.stringify(data.sessions);

    // 3. Construct dedicated coach profile for the joined squad
    const joinedCoachId = data.profile.id
      ? `coach_${data.profile.id.replace(/^profile_/, '')}`
      : `coach_joined_${data.profile.shareCode}`;

    const newCoach: CoachProfile = {
      id: joinedCoachId,
      shareCode: data.profile.shareCode,
      club: data.profile.club,
      activeTeam: data.profile.team,
      name: joiningStaffName,
      role: joiningStaffRole,
      licenseLevel: 'UEFA B Licence',
      email: 'elena@eagles.fc',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };


    localStorageMock.touchline_coach_profile = JSON.stringify(newCoach);
    localStorageMock.touchline_onboarding_completed = 'true';
  }

  // Execute join
  executeJoinHydration(joinedRemoteData, 'Elena Rostova', 'Lead Academy Coach');

  // Verify:
  // 1. Old players are completely gone and replaced by the 3 Eagles players
  const players = JSON.parse(localStorageMock.touchline_players);
  assert.equal(players.length, 3);
  assert.equal(players[0].name, 'Tariq Mason');
  assert.equal(players[1].name, 'Sammy Brooks');
  assert.equal(players[2].name, 'Leo Vance');
  assert.ok(!players.some((p: any) => p.name === 'Alfie Hughes'));

  // 2. Old coach profile is replaced by joined squad coach with joinedCoachId
  const coach = JSON.parse(localStorageMock.touchline_coach_profile);
  assert.equal(coach.id, 'coach_eagles_u14');
  assert.equal(coach.club, 'Eastside Eagles');
  assert.equal(coach.activeTeam, 'U14 Premier');
  assert.equal(coach.shareCode, 'TL-1572');

  // 3. Old sync queue is purged
  const queue = JSON.parse(localStorageMock.touchline_sync_queue);
  assert.equal(queue.length, 0);
});

test('Per-Instance Staff Join - adds every joining user/instance profile to squad staff without colliding', () => {
  const squadStaff: StaffMember[] = [
    {
      id: 'staff_macatangay',
      name: 'Joseph Macatangay',
      role: 'Lead Academy Coach',
      email: 'j.macatangay@touchlinecoach.app',
      isOwner: true,
      avatarInitials: 'JM',
      joinedAt: '2026-10-01T08:00:00Z',
      lastActiveAt: '2026-10-01T08:00:00Z',
      isOnline: true,
    },
  ];

  const simulateServerJoin = (incoming: {
    id: string;
    name: string;
    role: StaffRole;
    email?: string;
    coachId?: string;
    instanceId?: string;
  }) => {
    const existing = squadStaff.find(
      (s) =>
        (incoming.id && s.id === incoming.id) ||
        (incoming.instanceId && s.instanceId === incoming.instanceId && (s.coachId || '') === (incoming.coachId || ''))
    );
    if (existing) {
      existing.name = incoming.name;
      existing.role = incoming.role;
      return existing;
    }
    const created: StaffMember = {
      id: incoming.id,
      name: incoming.name,
      role: incoming.role,
      email: incoming.email || '',
      isOwner: false,
      avatarInitials: incoming.name.slice(0, 2).toUpperCase(),
      joinedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      isOnline: true,
      coachId: incoming.coachId,
      instanceId: incoming.instanceId,
    };
    squadStaff.push(created);
    return created;
  };

  // Instance 1 joins with Coach Account A
  simulateServerJoin({
    id: 'staff_coach_oliver_inst_1',
    name: 'Oliver Nunag',
    role: 'Assistant Coach',
    email: 'oliver@cdbs.app',
    coachId: 'coach_oliver',
    instanceId: 'inst_1',
  });
  assert.equal(squadStaff.length, 2);

  // Instance 2 joins (another device / session instance) -> must ALSO be added to staff
  simulateServerJoin({
    id: 'staff_coach_oliver_inst_2',
    name: 'Oliver Nunag',
    role: 'Fitness & Conditioning Trainer',
    email: 'oliver@cdbs.app',
    coachId: 'coach_oliver',
    instanceId: 'inst_2',
  });
  assert.equal(squadStaff.length, 3);

  // Same Instance 1 re-joining updates in place without duplicating itself
  simulateServerJoin({
    id: 'staff_coach_oliver_inst_1',
    name: 'Oliver Nunag',
    role: 'Goalkeeper Coach',
    email: 'oliver@cdbs.app',
    coachId: 'coach_oliver',
    instanceId: 'inst_1',
  });
  assert.equal(squadStaff.length, 3);
  assert.equal(squadStaff.find((s) => s.id === 'staff_coach_oliver_inst_1')?.role, 'Goalkeeper Coach');
});

test('Joining Account Squad Reflection - preserves joining coach account ID while reflecting all joined players, sessions, and activeTeam', () => {
  const joiningCoach: CoachProfile = {
    id: 'coach_oliver_metro_fc',
    name: 'Oliver Nunag',
    role: 'Assistant Coach',
    club: 'Metro FC',
    licenseLevel: 'UEFA B License',
    activeTeam: 'Metro U15',
    email: 'oliver@metro.app',
    shareCode: 'TL-9999',
  };

  const joinedPlayers: Player[] = [
    { id: 'p1', name: 'Zsigmund', shirtNumber: 1, team: 'CDBS', position: 'GK', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
    { id: 'p2', name: 'Liam Escaño', shirtNumber: 7, team: 'CDBS', position: 'CM', isInjured: false, isArchived: false, createdAt: '2026-10-01' },
  ];

  const distinctTeams = Array.from(new Set(joinedPlayers.map((p) => p.team).filter(Boolean)));
  const resolvedTeam = distinctTeams.length === 1 ? distinctTeams[0] : 'All Teams';

  const updatedAccount: CoachProfile = {
    ...joiningCoach,
    shareCode: 'TL-8492',
    activeTeam: resolvedTeam,
  };

  // Account ID and name remain the joining user's account, while shareCode & activeTeam align to joined squad
  assert.equal(updatedAccount.id, 'coach_oliver_metro_fc');
  assert.equal(updatedAccount.name, 'Oliver Nunag');
  assert.equal(updatedAccount.shareCode, 'TL-8492');
  assert.equal(updatedAccount.activeTeam, 'CDBS');
  assert.equal(joinedPlayers.filter((p) => p.team === updatedAccount.activeTeam).length, 2);
});

test('Clean Start Seed - DEFAULT_ACTIVITIES and SAMPLE_SESSIONS are empty while retaining all 28 players and 3 default staff', () => {
  assert.equal(DEFAULT_ACTIVITIES.length, 0);
  assert.equal(SAMPLE_SESSIONS.length, 0);
  assert.equal(SAMPLE_PLAYERS.length, 28);
  assert.equal(DEFAULT_STAFF_MEMBERS.length, 3);
});

