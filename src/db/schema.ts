import { relations } from 'drizzle-orm';
import {
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name'),
  createdAt: timestamp('created_at').defaultNow(),
});

export const squads = pgTable('squads', {
  id: text('id').primaryKey(),
  shareCode: text('share_code').notNull().unique(),
  name: text('name').notNull(),
  club: text('club').notNull(),
  team: text('team').notNull(),
  version: integer('version').notNull().default(1),
  lastSeq: integer('last_seq').notNull().default(0),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const coaches = pgTable('coaches', {
  coachId: text('coach_id').primaryKey(),
  squadId: text('squad_id')
    .notNull()
    .references(() => squads.id, { onDelete: 'cascade' }),
  profileJson: text('profile_json').notNull(),
  createdAt: text('created_at').notNull(),
  updatedAt: text('updated_at').notNull(),
});

export const staffMembers = pgTable(
  'staff_members',
  {
    id: text('id').primaryKey(),
    squadId: text('squad_id')
      .notNull()
      .references(() => squads.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    role: text('role').notNull(),
    email: text('email').notNull().default(''),
    isOwner: boolean('is_owner').notNull().default(false),
    avatarInitials: text('avatar_initials').notNull(),
    joinedAt: text('joined_at').notNull(),
    lastActiveAt: text('last_active_at').notNull(),
    isOnline: boolean('is_online').notNull().default(false),
    coachId: text('coach_id'),
    instanceId: text('instance_id'),
  },
  (t) => [index('idx_staff_squad').on(t.squadId)]
);

export const players = pgTable(
  'players',
  {
    squadId: text('squad_id')
      .notNull()
      .references(() => squads.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    shirtNumber: integer('shirt_number').notNull(),
    team: text('team').notNull(),
    position: text('position').notNull(),
    medicalNote: text('medical_note'),
    isInjured: boolean('is_injured').notNull().default(false),
    isArchived: boolean('is_archived').notNull().default(false),
    updatedByCoach: text('updated_by_coach'),
    createdAt: text('created_at').notNull(),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.squadId, t.id] })]
);

export const sessions = pgTable(
  'sessions',
  {
    squadId: text('squad_id')
      .notNull()
      .references(() => squads.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    title: text('title').notNull(),
    type: text('type').notNull(),
    date: text('date').notNull(),
    time: text('time').notNull(),
    location: text('location').notNull(),
    team: text('team').notNull(),
    notes: text('notes'),
    attachmentUrl: text('attachment_url'),
    matchDetailsJson: text('match_details_json'),
    baseVersion: integer('base_version').notNull().default(1),
    coachName: text('coach_name'),
    coachRole: text('coach_role'),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
  },
  (t) => [primaryKey({ columns: [t.squadId, t.id] })]
);

export const sessionAttendance = pgTable(
  'session_attendance',
  {
    squadId: text('squad_id').notNull(),
    sessionId: text('session_id').notNull(),
    playerId: text('player_id').notNull(),
    status: text('status').notNull(),
    updatedAt: text('updated_at').notNull(),
    updatedByStaffId: text('updated_by_staff_id'),
  },
  (t) => [
    primaryKey({ columns: [t.squadId, t.sessionId, t.playerId] }),
    foreignKey({
      columns: [t.squadId, t.sessionId],
      foreignColumns: [sessions.squadId, sessions.id],
      name: 'fk_attendance_session',
    }).onDelete('cascade'),
    index('idx_attendance_squad_session').on(t.squadId, t.sessionId),
  ]
);

export const activityResults = pgTable(
  'activity_results',
  {
    squadId: text('squad_id').notNull(),
    id: text('id').notNull(),
    sessionId: text('session_id').notNull(),
    activityId: text('activity_id').notNull(),
    playerId: text('player_id').notNull(),
    result: doublePrecision('result').notNull(),
    unit: text('unit').notNull(),
    timestamp: text('timestamp').notNull(),
    updatedAt: text('updated_at').notNull(),
    notes: text('notes'),
    isInvalid: boolean('is_invalid').notNull().default(false),
    isPB: boolean('is_pb').notNull().default(false),
    targetHit: boolean('target_hit').notNull().default(false),
    recordedByCoach: text('recorded_by_coach'),
    deletedAt: text('deleted_at'),
  },
  (t) => [
    primaryKey({ columns: [t.squadId, t.id] }),
    foreignKey({
      columns: [t.squadId, t.sessionId],
      foreignColumns: [sessions.squadId, sessions.id],
      name: 'fk_results_session',
    }).onDelete('cascade'),
    index('idx_results_squad_session').on(t.squadId, t.sessionId),
  ]
);

export const activities = pgTable(
  'activities',
  {
    squadId: text('squad_id')
      .notNull()
      .references(() => squads.id, { onDelete: 'cascade' }),
    id: text('id').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    unit: text('unit').notNull(),
    winningRule: text('winning_rule').notNull(),
    description: text('description').notNull().default(''),
    benchmarksJson: text('benchmarks_json').notNull().default('{}'),
    updatedAt: text('updated_at').notNull(),
    deletedAt: text('deleted_at'),
    version: integer('version').notNull().default(1),
  },
  (t) => [primaryKey({ columns: [t.squadId, t.id] })]
);

export const syncChangelog = pgTable(
  'sync_changelog',
  {
    seq: serial('seq').primaryKey(),
    squadId: text('squad_id')
      .notNull()
      .references(() => squads.id, { onDelete: 'cascade' }),
    clientMutationId: text('client_mutation_id').notNull().unique(),
    entity: text('entity').notNull(),
    op: text('op').notNull(),
    entityId: text('entity_id').notNull(),
    payloadJson: text('payload_json'),
    staffId: text('staff_id'),
    staffName: text('staff_name'),
    staffRole: text('staff_role'),
    actionDescription: text('action_description'),
    createdAt: text('created_at').notNull(),
  },
  (t) => [index('idx_changelog_squad_seq').on(t.squadId, t.seq)]
);

export const staffMessages = pgTable(
  'staff_messages',
  {
    id: text('id').primaryKey(),
    squadId: text('squad_id')
      .notNull()
      .references(() => squads.id, { onDelete: 'cascade' }),
    senderId: text('sender_id').notNull(),
    senderName: text('sender_name').notNull(),
    senderRole: text('sender_role').notNull(),
    senderInitials: text('sender_initials').notNull(),
    text: text('text').notNull(),
    category: text('category').notNull().default('general'),
    timestamp: text('timestamp').notNull(),
  },
  (t) => [index('idx_messages_squad_time').on(t.squadId, t.timestamp)]
);

export const activityFeed = pgTable(
  'activity_feed',
  {
    id: text('id').primaryKey(),
    squadId: text('squad_id')
      .notNull()
      .references(() => squads.id, { onDelete: 'cascade' }),
    staffId: text('staff_id').notNull(),
    staffName: text('staff_name').notNull(),
    staffRole: text('staff_role').notNull(),
    action: text('action').notNull(),
    details: text('details'),
    entityType: text('entity_type').notNull(),
    timestamp: text('timestamp').notNull(),
  },
  (t) => [index('idx_feed_squad_time').on(t.squadId, t.timestamp)]
);

export const squadsRelations = relations(squads, ({ many }) => ({
  coaches: many(coaches),
  staffMembers: many(staffMembers),
  players: many(players),
  sessions: many(sessions),
  activities: many(activities),
  syncChangelog: many(syncChangelog),
  staffMessages: many(staffMessages),
  activityFeed: many(activityFeed),
}));

export const coachesRelations = relations(coaches, ({ one }) => ({
  squad: one(squads, {
    fields: [coaches.squadId],
    references: [squads.id],
  }),
}));

export const staffMembersRelations = relations(staffMembers, ({ one }) => ({
  squad: one(squads, {
    fields: [staffMembers.squadId],
    references: [squads.id],
  }),
}));

export const playersRelations = relations(players, ({ one }) => ({
  squad: one(squads, {
    fields: [players.squadId],
    references: [squads.id],
  }),
}));

export const sessionsRelations = relations(sessions, ({ one, many }) => ({
  squad: one(squads, {
    fields: [sessions.squadId],
    references: [squads.id],
  }),
  attendance: many(sessionAttendance),
  results: many(activityResults),
}));

export const sessionAttendanceRelations = relations(sessionAttendance, ({ one }) => ({
  session: one(sessions, {
    fields: [sessionAttendance.squadId, sessionAttendance.sessionId],
    references: [sessions.squadId, sessions.id],
  }),
}));

export const activityResultsRelations = relations(activityResults, ({ one }) => ({
  session: one(sessions, {
    fields: [activityResults.squadId, activityResults.sessionId],
    references: [sessions.squadId, sessions.id],
  }),
}));

export const activitiesRelations = relations(activities, ({ one }) => ({
  squad: one(squads, {
    fields: [activities.squadId],
    references: [squads.id],
  }),
}));

export const syncChangelogRelations = relations(syncChangelog, ({ one }) => ({
  squad: one(squads, {
    fields: [syncChangelog.squadId],
    references: [squads.id],
  }),
}));

export const staffMessagesRelations = relations(staffMessages, ({ one }) => ({
  squad: one(squads, {
    fields: [staffMessages.squadId],
    references: [squads.id],
  }),
}));

export const activityFeedRelations = relations(activityFeed, ({ one }) => ({
  squad: one(squads, {
    fields: [activityFeed.squadId],
    references: [squads.id],
  }),
}));
