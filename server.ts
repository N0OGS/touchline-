import express, { Request, Response } from 'express';
import http from 'http';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import { DecodedIdToken } from 'firebase-admin/auth';
import { GoogleGenAI, Type } from '@google/genai';
import * as cloudSquadRepo from './src/server/cloudSquadRepo.ts';
import { AuthRequest, requireAuth, verifyBearerOrRawToken } from './src/middleware/auth.ts';
import {
  Activity,
  DeltaMutation,
  Player,
  Session,
  SharedProfile,
  StaffMember,
} from './src/types/coach.ts';
import { computeCollectionDeltas } from './src/utils/syncEngine.ts';
import { normalizeShareCode } from './src/utils/shareCode.ts';
import {
  autoFixPlayWithCritic,
  buildOpponentGhostShape,
  evaluateTacticalPlayCritique,
  getFormationByIdOrName,
  retrieveHistoricalPlayReferences,
  sanitizeAiTacticalResponse,
} from './src/utils/tacticsEngine.ts';
import {
  analyzeTacticalPlaysStore,
  applyTrainerPhantomAdjustments,
  categorizeIncomingPlayPattern,
  sanitizeTrainerResponse,
} from './src/utils/tacticsTrainer.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const isProduction = process.env.NODE_ENV === 'production';

function resolveServerPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--port' || args[i] === '-p') {
      const parsed = parseInt(args[i + 1] || '', 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    } else if (args[i].startsWith('--port=')) {
      const parsed = parseInt(args[i].split('=')[1] || '', 10);
      if (Number.isFinite(parsed) && parsed > 0) return parsed;
    }
  }

  const envPort = process.env.PORT ? parseInt(process.env.PORT, 10) : NaN;
  const nginxPort = process.env.NGINX_PORT ? parseInt(process.env.NGINX_PORT, 10) : NaN;
  const defaultAppPort = process.env.DEFAULT_APP_PORT
    ? parseInt(process.env.DEFAULT_APP_PORT, 10)
    : 3000;

  if (
    !isProduction &&
    Number.isFinite(envPort) &&
    Number.isFinite(nginxPort) &&
    envPort === nginxPort
  ) {
    return Number.isFinite(defaultAppPort) && defaultAppPort > 0 ? defaultAppPort : 3000;
  }

  return Number.isFinite(envPort) && envPort > 0 ? envPort : 3000;
}

function resolveServerHost(): string {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    if (args[i] === '--host' && args[i + 1]) {
      return args[i + 1];
    } else if (args[i].startsWith('--host=')) {
      return args[i].split('=')[1] || '0.0.0.0';
    }
  }
  return '0.0.0.0';
}

const PORT = resolveServerPort();
const HOST = resolveServerHost();
const DIST_DIR = path.resolve(__dirname, 'dist');

app.use(express.json({ limit: '15mb' }));

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

// Cloud Run health check endpoint
app.get('/healthz', (_req, res) => {
  res.status(200).send('OK');
});

// Real-time WebSocket & SSE room management
interface RoomClient {
  ws: WebSocket;
  squadId: string | null;
  staffId: string | null;
  staffName?: string;
  staffRole?: string;
  user?: DecodedIdToken | null;
  isAlive: boolean;
}

const wsClients = new Set<RoomClient>();
const squadRooms = new Map<string, Set<RoomClient>>();
const sseClientsMap = new Map<string, Set<Response>>();

function getOnlineStaffIds(squadId: string): Set<string> {
  const online = new Set<string>();
  const room = squadRooms.get(squadId);
  if (!room) return online;
  for (const client of room) {
    if (client.ws.readyState === WebSocket.OPEN && client.staffId) {
      online.add(client.staffId);
    }
  }
  return online;
}

function broadcastToRoom(squadId: string, payload: any, excludeWs?: WebSocket) {
  const serialized = JSON.stringify(payload);

  const room = squadRooms.get(squadId);
  if (room && room.size > 0) {
    for (const client of room) {
      if (excludeWs && client.ws === excludeWs) continue;
      if (client.ws.readyState === WebSocket.OPEN) {
        try {
          client.ws.send(serialized);
        } catch {}
      }
    }
  }

  const sseClients = sseClientsMap.get(squadId);
  if (sseClients && sseClients.size > 0) {
    const ssePayload = `data: ${serialized}\n\n`;
    for (const res of sseClients) {
      try {
        res.write(ssePayload);
      } catch {
        sseClients.delete(res);
      }
    }
  }
}

function broadcastPresence(squadId: string) {
  const onlineStaffIds = Array.from(getOnlineStaffIds(squadId));
  broadcastToRoom(squadId, {
    type: 'presence',
    squadId,
    onlineStaffIds,
    timestamp: new Date().toISOString(),
  });
}

function joinWsClientToRoom(
  client: RoomClient,
  squadId: string,
  staffId: string | null,
  staffName?: string,
  staffRole?: string
) {
  if (client.squadId && client.squadId !== squadId) {
    const prevRoom = squadRooms.get(client.squadId);
    if (prevRoom) {
      prevRoom.delete(client);
      broadcastPresence(client.squadId);
    }
  }

  client.squadId = squadId;
  client.staffId = staffId;
  client.staffName = staffName;
  client.staffRole = staffRole;

  if (!squadRooms.has(squadId)) {
    squadRooms.set(squadId, new Set());
  }
  squadRooms.get(squadId)!.add(client);
}

function removeWsClientFromRooms(client: RoomClient) {
  wsClients.delete(client);
  if (client.squadId) {
    const room = squadRooms.get(client.squadId);
    if (room) {
      room.delete(client);
      broadcastPresence(client.squadId);
      if (room.size === 0) {
        squadRooms.delete(client.squadId);
      }
    }
    client.squadId = null;
  }
}

// ============================================================================
// AUTHORITATIVE SQUAD & DELTA SYNC API ROUTES (Cloud SQL PostgreSQL + Auth)
// ============================================================================

app.get('/api/squad/:codeOrId/snapshot', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = await cloudSquadRepo.findSquadId(req.params.codeOrId);
    if (!squadId) {
      return res.status(404).json({ success: false, error: 'Squad not found. Check share code.' });
    }

    const snap = await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId));
    if (!snap) {
      return res.status(404).json({ success: false, error: 'Squad snapshot unavailable.' });
    }

    res.json({
      success: true,
      squadId: snap.profile.id,
      profile: snap.profile,
      players: snap.players,
      sessions: snap.sessions,
      activities: snap.activities,
      tombstones: snap.tombstones,
      currentSeq: snap.currentSeq,
      onlineStaffIds: Array.from(getOnlineStaffIds(squadId)),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Database query failed' });
  }
});

app.get('/api/squad/:squadId/changes', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = (await cloudSquadRepo.findSquadId(req.params.squadId)) || req.params.squadId;
    const sinceSeq = Math.max(0, parseInt(String(req.query.sinceSeq || '0'), 10) || 0);

    const changes = await cloudSquadRepo.getChangesSince(squadId, sinceSeq);
    if (!changes) {
      return res.status(404).json({ success: false, error: 'Squad not found' });
    }

    res.json({
      success: true,
      ...changes,
      onlineStaffIds: Array.from(getOnlineStaffIds(squadId)),
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Database query failed' });
  }
});

app.post('/api/squad/create', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { id, shareCode, name, club, team, owner, coachProfile, players, sessions, activities, staff } =
      req.body;
    if (!name || !team) {
      return res.status(400).json({ success: false, error: 'Name and Team are required' });
    }

    const snap = await cloudSquadRepo.createSquad({
      id,
      shareCode,
      name,
      club: club || 'Touchline FC',
      team,
      owner,
      coachProfile,
      players,
      sessions,
      activities,
      staff,
    });

    res.status(201).json({
      success: true,
      squadId: snap.profile.id,
      profile: snap.profile,
      players: snap.players,
      sessions: snap.sessions,
      activities: snap.activities,
      tombstones: snap.tombstones,
      currentSeq: snap.currentSeq,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to create squad' });
  }
});

app.post('/api/squad/join', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { code, staffMember } = req.body;
    if (!code || !staffMember || !staffMember.name) {
      return res.status(400).json({ success: false, error: 'Share code and staff member name required' });
    }

    const squadId = await cloudSquadRepo.findSquadId(code);
    if (!squadId) {
      return res
        .status(404)
        .json({ success: false, error: `No squad found with share code "${code}". Please verify code.` });
    }

    const onlineSet = getOnlineStaffIds(squadId);
    if (staffMember.id) onlineSet.add(staffMember.id);

    const joined = await cloudSquadRepo.joinSquad(squadId, staffMember, onlineSet);
    if (!joined) {
      return res.status(404).json({ success: false, error: 'Failed to join squad' });
    }

    broadcastToRoom(squadId, {
      type: 'staff_joined',
      squadId,
      profileId: squadId,
      staff: joined.activeStaff,
      allStaff: joined.snapshot.profile.staff,
      activityFeed: joined.snapshot.profile.activityFeed,
      version: joined.snapshot.profile.version,
      onlineStaffIds: Array.from(onlineSet),
    });

    res.json({
      success: true,
      squadId,
      profile: joined.snapshot.profile,
      activeStaff: joined.activeStaff,
      players: joined.snapshot.players,
      sessions: joined.snapshot.sessions,
      activities: joined.snapshot.activities,
      tombstones: joined.snapshot.tombstones,
      currentSeq: joined.snapshot.currentSeq,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to join squad' });
  }
});

app.post('/api/squad/:squadId/mutations', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = (await cloudSquadRepo.findSquadId(req.params.squadId)) || req.params.squadId;
    const { mutations, staffMember } = req.body as {
      mutations: DeltaMutation[];
      staffMember?: Partial<StaffMember>;
    };

    if (!Array.isArray(mutations)) {
      return res.status(400).json({ success: false, error: 'mutations array is required' });
    }

    const result = await cloudSquadRepo.applyMutations(squadId, mutations, staffMember);
    if (!result) {
      return res.status(404).json({ success: false, error: 'Squad not found' });
    }

    if (result.appliedEntries.length > 0) {
      broadcastToRoom(squadId, {
        type: 'delta',
        squadId,
        profileId: squadId,
        seq: result.currentSeq,
        version: result.version,
        updatedAt: result.updatedAt,
        entries: result.appliedEntries,
        author: staffMember,
        newActivity: result.newActivityFeedItems[0],
      });
    }

    res.json(result);
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to apply mutations' });
  }
});

app.post('/api/squad/:squadId/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = (await cloudSquadRepo.findSquadId(req.params.squadId)) || req.params.squadId;
    const { message } = req.body;
    if (!message || !message.text || !message.senderName) {
      return res.status(400).json({ success: false, error: 'Message text and sender are required' });
    }

    const saved = await cloudSquadRepo.addChatMessage(squadId, message);
    if (!saved) {
      return res.status(404).json({ success: false, error: 'Squad not found' });
    }

    broadcastToRoom(squadId, {
      type: 'chat_message',
      squadId,
      profileId: squadId,
      message: saved,
    });

    res.status(201).json({ success: true, message: saved });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to save message' });
  }
});

app.post('/api/squad/:squadId/staff', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = (await cloudSquadRepo.findSquadId(req.params.squadId)) || req.params.squadId;
    const { staffMember } = req.body;
    if (!staffMember || !staffMember.name) {
      return res.status(400).json({ success: false, error: 'Staff details missing' });
    }

    const updatedStaff = await cloudSquadRepo.upsertStaffMember(squadId, staffMember);
    if (!updatedStaff) {
      return res.status(404).json({ success: false, error: 'Squad not found' });
    }

    const snap = await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId));
    broadcastToRoom(squadId, {
      type: 'staff_updated',
      squadId,
      profileId: squadId,
      allStaff: snap?.profile.staff || updatedStaff,
      version: snap?.profile.version || 1,
    });

    res.json({ success: true, staff: snap?.profile.staff || updatedStaff });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to update staff' });
  }
});

app.delete('/api/squad/:squadId/staff/:staffId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = await cloudSquadRepo.findSquadId(req.params.squadId);
    if (!squadId) {
      return res.status(404).json({ success: false, error: 'Squad not found' });
    }

    const target = await cloudSquadRepo.getStaffMember(squadId, req.params.staffId);
    if (!target) {
      return res.status(404).json({ success: false, error: 'Staff member not found' });
    }
    if (target.isOwner) {
      return res.status(400).json({ success: false, error: 'Cannot remove the squad owner' });
    }

    const actor = req.body?.actor;
    const updatedStaff = await cloudSquadRepo.removeStaffMember(squadId, target.id, actor);
    if (!updatedStaff) {
      return res.status(400).json({ success: false, error: 'Unable to remove staff member' });
    }

    const snap = await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId));
    broadcastToRoom(squadId, {
      type: 'staff_updated',
      squadId,
      profileId: squadId,
      allStaff: snap?.profile.staff || updatedStaff,
      activityFeed: snap?.profile.activityFeed || [],
      version: snap?.profile.version || 1,
      removedStaffId: target.id,
      removedStaffName: target.name,
      actor,
    });

    res.json({
      success: true,
      staff: snap?.profile.staff || updatedStaff,
      activityFeed: snap?.profile.activityFeed || [],
      version: snap?.profile.version || 1,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to remove staff' });
  }
});

// ============================================================================
// COMPATIBLE SHARED PROFILE & COACH ENDPOINTS (Cloud SQL PostgreSQL + Auth)
// ============================================================================

app.get('/api/shared-profile/:codeOrId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = await cloudSquadRepo.findSquadId(req.params.codeOrId);
    if (!squadId) {
      return res.status(404).json({ error: 'Shared team profile not found. Check code.' });
    }

    const snap = await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId));
    if (!snap) {
      return res.status(404).json({ error: 'Shared team profile not found. Check code.' });
    }

    res.json({
      success: true,
      profile: snap.profile,
      players: snap.players,
      sessions: snap.sessions,
      activities: snap.activities,
      tombstones: snap.tombstones,
      currentSeq: snap.currentSeq,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Database query failed' });
  }
});

app.post('/api/shared-profile/create', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { name, club, team, owner, players, sessions, activities } = req.body;
    if (!name || !team) {
      return res.status(400).json({ error: 'Name and Team are required' });
    }

    const snap = await cloudSquadRepo.createSquad({
      name,
      club: club || 'Touchline FC',
      team,
      owner,
      players,
      sessions,
      activities,
    });

    res.status(201).json({ profile: snap.profile });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to create profile' });
  }
});

app.post('/api/shared-profile/save', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { profile, players, sessions, activities, allowEmptyOverwrite } = req.body as {
      profile: SharedProfile;
      players?: any[];
      sessions?: any[];
      activities?: any[];
      allowEmptyOverwrite?: boolean;
    };
    if (!profile || !profile.id) {
      return res.status(400).json({ error: 'Profile with ID required' });
    }

    const normCode = normalizeShareCode(profile.shareCode) || profile.shareCode;
    const existingSquadId =
      (await cloudSquadRepo.findSquadId(profile.id)) ||
      (await cloudSquadRepo.findSquadId(normCode));

    if (!existingSquadId) {
      const created = await cloudSquadRepo.createSquad({
        id: profile.id,
        shareCode: normCode,
        name: profile.name || 'Coaching Staff',
        club: profile.club || 'CDBS',
        team: profile.team || 'CDBS',
        staff: profile.staff,
        players: Array.isArray(players) ? players : [],
        sessions: Array.isArray(sessions) ? sessions : [],
        activities: Array.isArray(activities) ? activities : [],
      });
      return res.status(200).json({ success: true, profile: created.profile });
    }

    const snap = (await cloudSquadRepo.getSquadSnapshot(
      existingSquadId,
      getOnlineStaffIds(existingSquadId)
    ))!;
    const now = new Date().toISOString();
    const mutations: DeltaMutation[] = [];

    if (Array.isArray(players) && (players.length > 0 || allowEmptyOverwrite)) {
      mutations.push(...computeCollectionDeltas(snap.players, players, 'player', now));
    }
    if (Array.isArray(sessions) && (sessions.length > 0 || allowEmptyOverwrite)) {
      mutations.push(...computeCollectionDeltas(snap.sessions, sessions, 'session', now));
    }
    if (Array.isArray(activities) && (activities.length > 0 || allowEmptyOverwrite)) {
      mutations.push(...computeCollectionDeltas(snap.activities, activities, 'activity', now));
    }

    if (mutations.length > 0) {
      await cloudSquadRepo.applyMutations(existingSquadId, mutations);
    }
    if (Array.isArray(profile.staff)) {
      for (const st of profile.staff) {
        await cloudSquadRepo.upsertStaffMember(existingSquadId, st);
      }
    }

    const refreshed = (await cloudSquadRepo.getSquadSnapshot(
      existingSquadId,
      getOnlineStaffIds(existingSquadId)
    ))!;
    res.status(200).json({ success: true, profile: refreshed.profile });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to save shared profile' });
  }
});

app.post('/api/shared-profile/join', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { code, staffMember } = req.body;
    if (!code || !staffMember || !staffMember.name) {
      return res.status(400).json({ error: 'Share code and staff member name required' });
    }

    const squadId = await cloudSquadRepo.findSquadId(code);
    if (!squadId) {
      return res
        .status(404)
        .json({ error: `No team profile found with share code "${code}". Please verify code.` });
    }

    const onlineSet = getOnlineStaffIds(squadId);
    if (staffMember.id) onlineSet.add(staffMember.id);

    const joined = await cloudSquadRepo.joinSquad(squadId, staffMember, onlineSet);
    if (!joined) {
      return res.status(404).json({ error: `No team profile found with share code "${code}".` });
    }

    broadcastToRoom(squadId, {
      type: 'staff_joined',
      squadId,
      profileId: squadId,
      staff: joined.activeStaff,
      allStaff: joined.snapshot.profile.staff,
      activityFeed: joined.snapshot.profile.activityFeed,
      version: joined.snapshot.profile.version,
      onlineStaffIds: Array.from(onlineSet),
    });

    res.json({
      success: true,
      profile: joined.snapshot.profile,
      activeStaff: joined.activeStaff,
      players: joined.snapshot.players,
      sessions: joined.snapshot.sessions,
      activities: joined.snapshot.activities,
      tombstones: joined.snapshot.tombstones,
      currentSeq: joined.snapshot.currentSeq,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to join shared profile' });
  }
});

app.post('/api/shared-profile/:profileId/staff', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = await cloudSquadRepo.findSquadId(req.params.profileId);
    if (!squadId) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    const { staffMember } = req.body;
    if (!staffMember || !staffMember.name) {
      return res.status(400).json({ error: 'Staff details missing' });
    }

    const updated = await cloudSquadRepo.upsertStaffMember(squadId, staffMember);
    const snap = await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId));

    broadcastToRoom(squadId, {
      type: 'staff_updated',
      squadId,
      profileId: squadId,
      allStaff: snap?.profile.staff || updated,
      version: snap?.profile.version || 1,
    });

    res.json({ success: true, staff: snap?.profile.staff || updated });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to update staff' });
  }
});

app.delete(
  '/api/shared-profile/:profileId/staff/:staffId',
  requireAuth,
  async (req: AuthRequest, res: Response) => {
    try {
      const squadId = await cloudSquadRepo.findSquadId(req.params.profileId);
      if (!squadId) {
        return res.status(404).json({ success: false, error: 'Profile not found' });
      }

      const target = await cloudSquadRepo.getStaffMember(squadId, req.params.staffId);
      if (!target) {
        return res.status(404).json({ success: false, error: 'Staff member not found' });
      }
      if (target.isOwner) {
        return res.status(400).json({ success: false, error: 'Cannot remove the squad owner' });
      }

      const actor = req.body?.actor;
      const updatedStaff = await cloudSquadRepo.removeStaffMember(squadId, target.id, actor);
      if (!updatedStaff) {
        return res.status(400).json({ success: false, error: 'Unable to remove staff member' });
      }

      const snap = await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId));
      broadcastToRoom(squadId, {
        type: 'staff_updated',
        squadId,
        profileId: squadId,
        allStaff: snap?.profile.staff || updatedStaff,
        activityFeed: snap?.profile.activityFeed || [],
        version: snap?.profile.version || 1,
        removedStaffId: target.id,
        removedStaffName: target.name,
        actor,
      });

      res.json({
        success: true,
        staff: snap?.profile.staff || updatedStaff,
        activityFeed: snap?.profile.activityFeed || [],
        version: snap?.profile.version || 1,
      });
    } catch (error: any) {
      res.status(500).json({ success: false, error: error?.message || 'Failed to remove staff' });
    }
  }
);

app.post('/api/shared-profile/:profileId/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = await cloudSquadRepo.findSquadId(req.params.profileId);
    if (!squadId) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    const { staffMember, actionDescription, entityData } = req.body;
    const snap = (await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId)))!;
    const now = new Date().toISOString();
    const mutations: DeltaMutation[] = [];

    if (entityData?.players) {
      mutations.push(
        ...computeCollectionDeltas(snap.players, entityData.players, 'player', now).map((m) => ({
          ...m,
          staffMember,
          actionDescription,
        }))
      );
    }
    if (entityData?.sessions) {
      mutations.push(
        ...computeCollectionDeltas(snap.sessions, entityData.sessions, 'session', now).map((m) => ({
          ...m,
          staffMember,
          actionDescription,
        }))
      );
    }
    if (entityData?.activities) {
      mutations.push(
        ...computeCollectionDeltas(snap.activities, entityData.activities, 'activity', now).map(
          (m) => ({
            ...m,
            staffMember,
            actionDescription,
          })
        )
      );
    }

    const applyRes = await cloudSquadRepo.applyMutations(squadId, mutations, staffMember);
    const refreshed = (await cloudSquadRepo.getSquadSnapshot(
      squadId,
      getOnlineStaffIds(squadId)
    ))!;

    if (applyRes && applyRes.appliedEntries.length > 0) {
      broadcastToRoom(squadId, {
        type: 'delta',
        squadId,
        profileId: squadId,
        seq: applyRes.currentSeq,
        version: applyRes.version,
        updatedAt: applyRes.updatedAt,
        entries: applyRes.appliedEntries,
        author: staffMember,
        newActivity: applyRes.newActivityFeedItems[0],
      });
    }

    res.json({
      success: true,
      version: refreshed.profile.version,
      currentSeq: refreshed.currentSeq,
      profile: refreshed.profile,
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Sync failed' });
  }
});

app.get('/api/shared-profile/:profileId/events', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = await cloudSquadRepo.findSquadId(req.params.profileId);
    if (!squadId) {
      return res.status(404).send('Profile not found');
    }
    const snap = (await cloudSquadRepo.getSquadSnapshot(squadId, getOnlineStaffIds(squadId)))!;

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('\n');

    if (!sseClientsMap.has(squadId)) {
      sseClientsMap.set(squadId, new Set());
    }
    const clients = sseClientsMap.get(squadId)!;
    clients.add(res);

    res.write(
      `data: ${JSON.stringify({
        type: 'connected',
        profileId: squadId,
        squadId,
        version: snap.profile.version,
        currentSeq: snap.currentSeq,
      })}\n\n`
    );

    const heartbeatTimer = setInterval(() => {
      try {
        res.write(': keepalive\n\n');
      } catch {
        clearInterval(heartbeatTimer);
      }
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeatTimer);
      clients.delete(res);
    });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to subscribe to events' });
  }
});

app.post('/api/shared-profile/:profileId/chat', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const squadId = await cloudSquadRepo.findSquadId(req.params.profileId);
    if (!squadId) {
      return res.status(404).json({ error: 'Profile not found' });
    }

    const { message } = req.body;
    if (!message || !message.text || !message.senderName) {
      return res.status(400).json({ error: 'Message text and sender are required' });
    }

    const saved = await cloudSquadRepo.addChatMessage(squadId, message);
    if (!saved) {
      return res.status(500).json({ error: 'Failed to store chat message' });
    }

    broadcastToRoom(squadId, {
      type: 'chat_message',
      squadId,
      profileId: squadId,
      message: saved,
    });

    res.status(201).json({ success: true, message: saved });
  } catch (error: any) {
    res.status(500).json({ error: error?.message || 'Failed to store chat message' });
  }
});

app.delete('/api/shared-profile/:profileId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const deletedId = await cloudSquadRepo.deleteSquad(req.params.profileId.trim());
    if (!deletedId) {
      return res.status(404).json({ success: false, error: 'Shared profile not found' });
    }

    const clients = sseClientsMap.get(deletedId);
    if (clients) {
      clients.forEach((c) => {
        try {
          c.end();
        } catch {}
      });
      sseClientsMap.delete(deletedId);
    }

    const wsRoom = squadRooms.get(deletedId);
    if (wsRoom) {
      wsRoom.forEach((c) => {
        try {
          c.ws.close(1000, 'Squad deleted');
        } catch {}
      });
      squadRooms.delete(deletedId);
    }

    res.json({ success: true, message: `Shared profile "${deletedId}" deleted.` });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to delete shared profile' });
  }
});

app.get('/api/coaches', requireAuth, async (_req: AuthRequest, res: Response) => {
  try {
    const list = await cloudSquadRepo.listCoachAccounts();
    res.json({ success: true, count: list.length, coaches: list });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Database query failed' });
  }
});

app.get('/api/coach/:coachId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const coachId = req.params.coachId.trim();
    const data = await cloudSquadRepo.getCoachAccount(coachId);
    if (!data) {
      return res.status(404).json({
        success: false,
        error: `No online database found for coach ID "${coachId}".`,
      });
    }
    res.json({ success: true, data });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Database query failed' });
  }
});

app.post('/api/coach/save', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const { coachId, shareCode, profile, players, staff, sessions, activities, allowEmptyOverwrite } =
      req.body;
    if (!profile || !profile.name) {
      return res.status(400).json({ success: false, error: 'Coach profile with name is required' });
    }

    const effectiveCoachId: string =
      coachId ||
      profile.id ||
      `coach_${profile.name.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${(profile.club || 'afc')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '_')}`;

    const saved = await cloudSquadRepo.saveCoachAccount({
      coachId: effectiveCoachId,
      shareCode,
      profile,
      players,
      staff,
      sessions,
      activities,
      allowEmptyOverwrite,
    });

    res.status(200).json({
      success: true,
      coachId: saved.coachId,
      squadId: saved.squadId,
      version: saved.version,
      currentSeq: saved.currentSeq,
      updatedAt: saved.updatedAt,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to save coach account' });
  }
});

app.post('/api/coach/:coachId/sync', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const coachId = req.params.coachId.trim();
    const { items, staffMember } = req.body as { items: any[]; staffMember?: Partial<StaffMember> };
    const account = await cloudSquadRepo.getCoachAccount(coachId);
    if (!account) {
      return res.status(404).json({ success: false, error: 'Coach database not found' });
    }

    const now = new Date().toISOString();
    const mutations: DeltaMutation[] = [];

    if (Array.isArray(items)) {
      for (const item of items) {
        if (!item || !item.entity) continue;
        if (Array.isArray(item.payload)) {
          const ts = item.updatedAt || now;
          const computed =
            item.entity === 'player'
              ? computeCollectionDeltas(account.players, item.payload as Player[], 'player', ts)
              : item.entity === 'session'
                ? computeCollectionDeltas(account.sessions, item.payload as Session[], 'session', ts)
                : computeCollectionDeltas(account.activities, item.payload as Activity[], 'activity', ts);
          mutations.push(
            ...computed.map((m) => ({
              ...m,
              staffMember: staffMember as any,
              actionDescription: item.actionDescription,
            }))
          );
        } else if (item.payload && (item.entityId || item.payload.id)) {
          mutations.push({
            clientMutationId: item.clientMutationId || item.id || `leg_${Date.now()}_${Math.random()}`,
            entity: item.entity,
            op: item.action === 'delete' ? 'delete' : 'upsert',
            entityId: item.entityId || item.payload.id,
            payload: item.payload,
            updatedAt: item.updatedAt || now,
            actionDescription: item.actionDescription,
            staffMember: staffMember as any,
          });
        }
      }
    }

    const applyRes = await cloudSquadRepo.applyMutations(account.squadId, mutations, staffMember);
    if (applyRes && applyRes.appliedEntries.length > 0) {
      broadcastToRoom(account.squadId, {
        type: 'delta',
        squadId: account.squadId,
        profileId: account.squadId,
        seq: applyRes.currentSeq,
        version: applyRes.version,
        updatedAt: applyRes.updatedAt,
        entries: applyRes.appliedEntries,
        author: staffMember,
        newActivity: applyRes.newActivityFeedItems[0],
      });
    }

    res.json({
      success: true,
      coachId,
      squadId: account.squadId,
      version: applyRes?.version || account.version,
      currentSeq: applyRes?.currentSeq || account.currentSeq,
      updatedAt: applyRes?.updatedAt || now,
    });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Coach sync failed' });
  }
});

app.delete('/api/coach/:coachId', requireAuth, async (req: AuthRequest, res: Response) => {
  try {
    const coachId = req.params.coachId.trim();
    const ok = await cloudSquadRepo.deleteCoachAccount(coachId);
    if (!ok) {
      return res.status(404).json({ success: false, error: 'Coach database not found' });
    }
    res.json({ success: true, message: `Coach database "${coachId}" deleted.` });
  } catch (error: any) {
    res.status(500).json({ success: false, error: error?.message || 'Failed to delete coach database' });
  }
});

// ============================================================================
// SERVER-SIDE AI TACTICAL ENGINE (Gemini @google/genai)
// ============================================================================

app.post('/api/tactics/recommend', async (req: Request, res: Response) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
      });
    }

    const {
      format,
      formation,
      phase,
      customPrompt,
      teamSummary,
      currentTokens,
      learnedPlayHistory,
      opponentFormation,
      matchState,
      mode,
      currentPlaySummary,
    } = req.body || {};

    if (!format || !['7v7', '8v8', '11v11'].includes(format)) {
      return res.status(400).json({ success: false, error: 'Valid format (7v7, 8v8, 11v11) is required.' });
    }
    if (!Array.isArray(currentTokens) || currentTokens.length === 0) {
      return res.status(400).json({ success: false, error: 'Current board tokens are required.' });
    }

    const safeMatchState =
      matchState === 'chasing_goal' ||
      matchState === 'protecting_lead' ||
      matchState === 'vs_high_press' ||
      matchState === 'vs_low_block'
        ? matchState
        : 'balanced';

    const safeMode = mode === 'evolve' ? 'evolve' : 'new';
    const formationDef = getFormationByIdOrName(format, formation);

    const safeSummary = {
      team: String(teamSummary?.team || 'Squad'),
      format,
      playerProfiles: Array.isArray(teamSummary?.playerProfiles) ? teamSummary.playerProfiles : [],
      teamSpeedAvg: typeof teamSummary?.teamSpeedAvg === 'number' ? teamSummary.teamSpeedAvg : null,
      teamAgilityAvg: typeof teamSummary?.teamAgilityAvg === 'number' ? teamSummary.teamAgilityAvg : null,
      teamEnduranceAvg: typeof teamSummary?.teamEnduranceAvg === 'number' ? teamSummary.teamEnduranceAvg : null,
      teamTechnicalAvg: typeof teamSummary?.teamTechnicalAvg === 'number' ? teamSummary.teamTechnicalAvg : null,
      recommendedStyle: String(teamSummary?.recommendedStyle || 'Balanced Positional Structure'),
      keyInsight: String(teamSummary?.keyInsight || ''),
    };

    const savedHistory = Array.isArray(learnedPlayHistory) ? learnedPlayHistory : [];
    const ragReferences = retrieveHistoricalPlayReferences({
      format,
      phase: phase || 'attacking',
      opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
      matchState: safeMatchState,
      customPrompt: typeof customPrompt === 'string' ? customPrompt : '',
      summary: safeSummary,
      savedPlays: savedHistory,
      limit: 4,
    });

    const opponentShape =
      typeof opponentFormation === 'string' && opponentFormation.trim()
        ? buildOpponentGhostShape(format, opponentFormation.trim(), safeMatchState)
        : [];

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const compactTokens = currentTokens.map((t: any) => ({
      slotId: String(t.slotId || ''),
      role: String(t.role || ''),
      label: String(t.label || ''),
      shirtNumber: Number(t.shirtNumber || 0),
      x: Number(t.x || 50),
      y: Number(t.y || 50),
      targetX: Number(t.targetX ?? t.x ?? 50),
      targetY: Number(t.targetY ?? t.y ?? 50),
      stepOrder: Number(t.stepOrder || 1),
      routeType: String(t.routeType || 'run'),
      playerProfile: safeSummary.playerProfiles.find((p: any) => p.playerId === t.playerId) || null,
    }));

    const compactHistory = savedHistory.slice(0, 10).map((h: any) => ({
      name: h.name,
      format: h.format,
      formation: h.formation,
      phase: h.phase,
      eraOrigin: h.eraOrigin,
      opponentFormation: h.opponentFormation,
      rating: h.rating,
      outcomeTag: h.outcomeTag,
      successScore: h.successScore,
      usageCount: h.usageCount,
    }));

    const promptPayload = {
      mode: safeMode,
      format,
      formation: formationDef.name,
      phase: phase || 'attacking',
      opponentFormation: opponentFormation || 'Unspecified',
      matchState: safeMatchState,
      coachFocus:
        typeof customPrompt === 'string' && customPrompt.trim()
          ? customPrompt.trim()
          : safeMode === 'evolve'
            ? 'Evolve the weakest routes in the current play to exploit opponent gaps and improve spacing/stamina balance'
            : 'Design an optimal play drawing from 50+ years of historical tactical principles tailored to current squad stats',
      currentPlaySummary: safeMode === 'evolve' ? currentPlaySummary || null : null,
      teamAverages: {
        speed: safeSummary.teamSpeedAvg,
        agility: safeSummary.teamAgilityAvg,
        endurance: safeSummary.teamEnduranceAvg,
        technical: safeSummary.teamTechnicalAvg,
        detectedStyle: safeSummary.recommendedStyle,
      },
      historicalTacticalReferences: ragReferences,
      opponentCoordinates: opponentShape,
      playersOnBoard: compactTokens,
      learnedPlayOutcomes: compactHistory,
    };

    const responseSchema = {
      type: Type.OBJECT,
      properties: {
        name: { type: Type.STRING, description: 'Short tactical play title' },
        formation: { type: Type.STRING, description: 'Formation name e.g. 2-3-1 or 4-3-3' },
        phase: { type: Type.STRING, description: 'One of attacking, defending, transition, set_piece' },
        eraOrigin: {
          type: Type.STRING,
          description: 'Historical tactical lineage e.g. 1974 Total Football or 2016 Guardiola 3-2 Box',
        },
        inspiredBy: {
          type: Type.STRING,
          description: 'Specific system/principle adapted or synthesized e.g. Cruyff Half-Space Third-Man',
        },
        objective: { type: Type.STRING, description: 'One-sentence tactical objective' },
        rationale: {
          type: Type.STRING,
          description: 'Why this play fits current squad drill stats, opponent shape, and learned outcomes',
        },
        ballStart: {
          type: Type.OBJECT,
          properties: {
            x: { type: Type.NUMBER },
            y: { type: Type.NUMBER },
          },
          required: ['x', 'y'],
        },
        ballEnd: {
          type: Type.OBJECT,
          properties: {
            x: { type: Type.NUMBER },
            y: { type: Type.NUMBER },
          },
          required: ['x', 'y'],
        },
        tokens: {
          type: Type.ARRAY,
          items: {
            type: Type.OBJECT,
            properties: {
              slotId: { type: Type.STRING },
              x: { type: Type.NUMBER },
              y: { type: Type.NUMBER },
              targetX: { type: Type.NUMBER },
              targetY: { type: Type.NUMBER },
              stepOrder: { type: Type.INTEGER, description: '1, 2, or 3 execution wave' },
              routeType: { type: Type.STRING, description: 'One of run, pass, press, cover' },
              instruction: { type: Type.STRING, description: 'Concise action cue referencing player strength' },
            },
            required: ['slotId', 'x', 'y', 'targetX', 'targetY', 'stepOrder', 'routeType', 'instruction'],
          },
        },
      },
      required: [
        'name',
        'formation',
        'phase',
        'eraOrigin',
        'inspiredBy',
        'objective',
        'rationale',
        'ballStart',
        'ballEnd',
        'tokens',
      ],
    };

    const systemInstruction =
      'You are an elite UEFA Pro football tactician and football historian trained on 50+ years of tactical evolution ' +
      '(1970s Total Football rotations, 1980s Sacchi compact zonal pressing, 1990s Cruyff/Van Gaal positional triangles, 2000s vertical counters, 2010s+ Guardiola inverted fullbacks & Klopp gegenpressing, plus 7v7/8v8 youth FUNino systems). ' +
      'Coordinate system: x is 4..96 left-to-right; y is 4..96 where y=8 is opponent goal (attacking upwards) and y=92 is own goal. ' +
      'Opponent markers in opponentCoordinates attack downward from y=8. Position phantom (targetX, targetY) coordinates in open half-spaces and gaps BETWEEN opponent markers (keep teammates >= 8.5 units apart at destinations) and maintain at least 2-3 rest-defense cover players at y >= 56 when attacking. ' +
      'Every token in playersOnBoard must keep its exact slotId. Tailor sprint distances to player enduranceScore/speedScore and adapt or synthesize from historicalTacticalReferences and learnedPlayOutcomes. ' +
      'Keep coaching instructions concise (under 14 words each).';

    const generateCandidate = async (userPromptText: string) => {
      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: userPromptText,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema,
        },
      });
      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('Gemini returned an empty tactical response.');
      }
      return JSON.parse(rawText);
    };

    const initialPrompt =
      safeMode === 'evolve'
        ? `Evolve and optimize the active play's phantom routes and weak links against ${opponentFormation || 'opponent'} (${safeMatchState}). Preserve working elements while improving spacing, opponent gap exploitation, and squad fitness fit.\nInput context:\n${JSON.stringify(promptPayload)}`
        : `Design an optimal tactical play (adapting historicalTacticalReferences or synthesizing a novel hybrid) with semi-solid phantom destination coordinates for each slot on the pitch.\nInput context:\n${JSON.stringify(promptPayload)}`;

    let rawCandidate = await generateCandidate(initialPrompt);
    let sanitized = sanitizeAiTacticalResponse({
      raw: rawCandidate,
      format,
      formation: formationDef,
      phase: phase || 'attacking',
      currentTokens,
      team: safeSummary.team,
      summary: safeSummary,
      opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
      matchState: safeMatchState,
    });

    let critique = evaluateTacticalPlayCritique({
      play: sanitized,
      summary: safeSummary,
      opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
      matchState: safeMatchState,
    });

    // 2-Pass Agentic Self-Critique Refinement when spatial/fitness critic flags significant issues
    if (critique.score < 76 && critique.issues.length > 0) {
      try {
        const repairPrompt = `Your initial tactical draft scored ${critique.score}/100 on the Pitch Spatial & Stamina Critic.\nIssues to fix:\n${critique.issues
          .map((i) => `- [${i.severity}] ${i.message}`)
          .join('\n')}\n\nInitial candidate JSON:\n${JSON.stringify(rawCandidate)}\n\nRefine the coordinates and route types to resolve these issues while preserving the tactical idea.`;
        const refinedRaw = await generateCandidate(repairPrompt);
        const refinedSanitized = sanitizeAiTacticalResponse({
          raw: refinedRaw,
          format,
          formation: formationDef,
          phase: phase || 'attacking',
          currentTokens,
          team: safeSummary.team,
          summary: safeSummary,
          opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
          matchState: safeMatchState,
        });
        const refinedCritique = evaluateTacticalPlayCritique({
          play: refinedSanitized,
          summary: safeSummary,
          opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
          matchState: safeMatchState,
        });
        if (refinedCritique.score >= critique.score) {
          rawCandidate = refinedRaw;
          sanitized = refinedSanitized;
          critique = refinedCritique;
        }
      } catch (refineErr) {
        console.warn('[AI Tactics] Refinement pass skipped, keeping initial candidate:', refineErr);
      }
    }

    // Gentle deterministic safety clamp only if severe spacing/rest-defense defects still remain
    if (critique.score < 72) {
      const fixed = autoFixPlayWithCritic({
        play: sanitized,
        summary: safeSummary,
        opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
        matchState: safeMatchState,
      });
      sanitized = fixed.play;
      critique = fixed.critique;
    }

    res.json({
      success: true,
      recommendation: {
        ...rawCandidate,
        name: sanitized.name,
        formation: sanitized.formation,
        phase: sanitized.phase,
        eraOrigin: sanitized.eraOrigin,
        inspiredBy: sanitized.inspiredBy,
        objective: sanitized.objective,
        rationale: sanitized.rationale,
        ballStart: sanitized.ballStart,
        ballEnd: sanitized.ballEnd,
        tokens: sanitized.tokens.map((t) => ({
          slotId: t.slotId,
          x: t.x,
          y: t.y,
          targetX: t.targetX,
          targetY: t.targetY,
          stepOrder: t.stepOrder,
          routeType: t.routeType,
          instruction: t.instruction,
        })),
      },
      critique,
      ragSources: ragReferences.map((r) => ({
        id: r.id,
        name: r.name,
        era: r.era,
        originSystem: r.originSystem,
        relevanceScore: r.relevanceScore,
      })),
    });
  } catch (error: any) {
    console.error('[AI Tactics] Failed generating tactical recommendation:', error);
    const statusCode =
      typeof error?.status === 'number' && error.status >= 400 && error.status < 600
        ? error.status
        : 502;
    res.status(statusCode).json({
      success: false,
      error: error?.message || 'Failed to generate AI tactical recommendation.',
    });
  }
});

app.post('/api/tactics/trainer', async (req: Request, res: Response) => {
  try {
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) {
      return res.status(503).json({
        success: false,
        error: 'Gemini API key is not configured on the server. Check Settings > Secrets.',
      });
    }

    const { activePlay, savedPlays, teamSummary, opponentFormation, matchState } = req.body || {};

    if (!activePlay || !Array.isArray(activePlay.tokens) || activePlay.tokens.length === 0) {
      return res.status(400).json({
        success: false,
        error: 'Active play with board tokens is required for Tactical Trainer analysis.',
      });
    }

    const rawFormat = activePlay.format;
    if (rawFormat !== '7v7' && rawFormat !== '8v8' && rawFormat !== '11v11') {
      return res.status(400).json({
        success: false,
        error: 'Valid format (7v7, 8v8, 11v11) is required.',
      });
    }
    const format: '7v7' | '8v8' | '11v11' = rawFormat;

    const safeSavedPlays = Array.isArray(savedPlays) ? savedPlays : [];
    const storeAnalysis = analyzeTacticalPlaysStore(safeSavedPlays);
    const activePattern = categorizeIncomingPlayPattern(activePlay);

    const safeMatchState =
      matchState === 'chasing_goal' ||
      matchState === 'protecting_lead' ||
      matchState === 'vs_high_press' ||
      matchState === 'vs_low_block'
        ? matchState
        : 'balanced';

    const safeSummary = {
      team: String(teamSummary?.team || activePlay.team || 'Squad'),
      format,
      playerProfiles: Array.isArray(teamSummary?.playerProfiles) ? teamSummary.playerProfiles : [],
      teamSpeedAvg: typeof teamSummary?.teamSpeedAvg === 'number' ? teamSummary.teamSpeedAvg : null,
      teamAgilityAvg: typeof teamSummary?.teamAgilityAvg === 'number' ? teamSummary.teamAgilityAvg : null,
      teamEnduranceAvg: typeof teamSummary?.teamEnduranceAvg === 'number' ? teamSummary.teamEnduranceAvg : null,
      teamTechnicalAvg: typeof teamSummary?.teamTechnicalAvg === 'number' ? teamSummary.teamTechnicalAvg : null,
      recommendedStyle: String(teamSummary?.recommendedStyle || 'Balanced Positional Structure'),
      keyInsight: String(teamSummary?.keyInsight || ''),
    };

    const currentCritique = evaluateTacticalPlayCritique({
      play: activePlay,
      summary: safeSummary,
      opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
      matchState: safeMatchState,
    });

    const opponentShape =
      typeof opponentFormation === 'string' && opponentFormation.trim()
        ? buildOpponentGhostShape(format, opponentFormation.trim(), safeMatchState)
        : [];

    const ai = new GoogleGenAI({
      apiKey,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });

    const trainerPromptPayload = {
      activePlay: {
        name: activePlay.name,
        format,
        formation: activePlay.formation,
        phase: activePlay.phase,
        patternCategory: activePattern.patternCategory,
        efficiencyIndex: activePattern.efficiencyIndex,
        avgRunDistance: activePattern.avgRunDistance,
        critiqueScore: currentCritique.score,
        critiqueIssues: currentCritique.issues.map((i) => i.message),
        tokens: activePlay.tokens.map((t: any) => ({
          slotId: t.slotId,
          role: t.role,
          label: t.label,
          x: t.x,
          y: t.y,
          targetX: t.targetX,
          targetY: t.targetY,
          stepOrder: t.stepOrder,
          routeType: t.routeType,
          instruction: t.instruction,
        })),
      },
      historicalStoreEfficiency: {
        totalPlays: storeAnalysis.totalPlays,
        formatStats: storeAnalysis.byFormat[format],
        crossFormatWinningSignal: storeAnalysis.topWinningSignal,
        crossFormatInefficiencySignal: storeAnalysis.topInefficiencySignal,
        recentCategorizedPlays: storeAnalysis.categorizedPlays.slice(0, 12),
      },
      squadAverages: {
        speed: safeSummary.teamSpeedAvg,
        agility: safeSummary.teamAgilityAvg,
        endurance: safeSummary.teamEnduranceAvg,
        technical: safeSummary.teamTechnicalAvg,
      },
      opponentFormation: opponentFormation || 'None',
      matchState: safeMatchState,
      opponentShape,
    };

    const response = await ai.models.generateContent({
      model: 'gemini-4-hydrogen',
      contents: `Analyze the historical TacticalPlays store efficiency and propose targeted phantom destination (targetX, targetY) improvements for the active ${format} play.\nInput:\n${JSON.stringify(trainerPromptPayload)}`,
      config: {
        systemInstruction:
          'You are the AI Tactical Trainer agent continuously auditing a coach\'s TacticalPlays store. ' +
          'Coordinate space: x is 4..96 left-to-right, y is 4..96 where y=8 is opponent goal and y=92 is own goal. ' +
          'Inspect historicalStoreEfficiency (especially formatStats, recentCategorizedPlays, and critiqueIssues) and suggest 2 to 6 high-impact PHANTOM movement adjustments (targetX, targetY, stepOrder, routeType, instruction, reason) that resolve spacing congestion, improve half-space passing angles, and fix historical inefficiency patterns without changing starting positions. ' +
          'Only reference existing slotId values from activePlay.tokens. Keep reasons and instructions concise.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            headline: { type: Type.STRING, description: 'Short summary title of the phantom upgrade' },
            efficiencyDiagnosis: {
              type: Type.STRING,
              description: 'Concise diagnosis referencing format efficiency data and active play bottlenecks',
            },
            expectedGain: {
              type: Type.STRING,
              description: 'Expected tactical outcome gain from adjusting these phantom targets',
            },
            adjustments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  slotId: { type: Type.STRING },
                  targetX: { type: Type.NUMBER },
                  targetY: { type: Type.NUMBER },
                  stepOrder: { type: Type.INTEGER, description: '1, 2, or 3' },
                  routeType: { type: Type.STRING, description: 'run, pass, press, or cover' },
                  instruction: { type: Type.STRING },
                  reason: { type: Type.STRING, description: 'Why moving this phantom target improves efficiency' },
                },
                required: ['slotId', 'targetX', 'targetY', 'stepOrder', 'routeType', 'instruction', 'reason'],
              },
            },
          },
          required: ['headline', 'efficiencyDiagnosis', 'expectedGain', 'adjustments'],
        },
      },
    });

    const rawText = (response.text ?? '').trim();
    if (!rawText) {
      return res.status(502).json({
        success: false,
        error: 'Gemini Tactical Trainer returned an empty response.',
      });
    }

    const parsed = JSON.parse(rawText);
    const trainerSuggestion = sanitizeTrainerResponse(parsed, activePlay);
    const previewPlay = applyTrainerPhantomAdjustments(activePlay, trainerSuggestion);
    const postCritique = evaluateTacticalPlayCritique({
      play: previewPlay,
      summary: safeSummary,
      opponentFormation: typeof opponentFormation === 'string' ? opponentFormation : undefined,
      matchState: safeMatchState,
    });

    res.json({
      success: true,
      analysis: storeAnalysis,
      activePattern,
      trainerSuggestion: {
        ...trainerSuggestion,
        critiqueScore: postCritique.score,
      },
    });
  } catch (error: any) {
    console.error('[AI Tactical Trainer] Failed analyzing TacticalPlays:', error);
    const statusCode =
      typeof error?.status === 'number' && error.status >= 400 && error.status < 600
        ? error.status
        : 502;
    res.status(statusCode).json({
      success: false,
      error: error?.message || 'Failed to generate AI Tactical Trainer improvements.',
    });
  }
});

// ============================================================================
// SERVER STARTUP, WEBSOCKET UPGRADE HANDLER & VITE MIDDLEWARE
// ============================================================================

async function startServer() {
  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (request, socket, head) => {
    const rawUrl = request.url || '';
    const pathname = rawUrl.split('?')[0];
    if (pathname !== '/ws') {
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request);
    });
  });

  wss.on('connection', (ws: WebSocket) => {
    const client: RoomClient = {
      ws,
      squadId: null,
      staffId: null,
      user: null,
      isAlive: true,
    };
    wsClients.add(client);

    ws.on('pong', () => {
      client.isAlive = true;
    });

    ws.on('message', async (rawData) => {
      try {
        const msg = JSON.parse(String(rawData));
        if (!msg || typeof msg.type !== 'string') return;

        if (msg.type === 'ping') {
          client.isAlive = true;
          ws.send(JSON.stringify({ type: 'pong', ts: Date.now() }));
          return;
        }

        if (msg.type === 'subscribe') {
          const verifiedUser = await verifyBearerOrRawToken(msg.idToken || '');
          if (!verifiedUser) {
            ws.send(
              JSON.stringify({
                type: 'auth_error',
                error: 'Authentication required to join live squad room',
              })
            );
            return;
          }
          client.user = verifiedUser;

          const targetSquadId =
            (await cloudSquadRepo.findSquadId(msg.squadId || msg.shareCode)) || msg.squadId;
          if (!targetSquadId) {
            ws.send(JSON.stringify({ type: 'error', error: 'Squad not found' }));
            return;
          }

          joinWsClientToRoom(
            client,
            targetSquadId,
            msg.staffId || null,
            msg.staffName,
            msg.staffRole
          );

          const sinceSeq = Math.max(0, Number(msg.sinceSeq) || 0);
          const changes = await cloudSquadRepo.getChangesSince(targetSquadId, sinceSeq);
          const onlineStaffIds = Array.from(getOnlineStaffIds(targetSquadId));

          ws.send(
            JSON.stringify({
              type: 'subscribed',
              squadId: targetSquadId,
              currentSeq: changes?.currentSeq || 0,
              version: changes?.version || 1,
              entries: changes?.entries || [],
              tombstones: changes?.tombstones || [],
              onlineStaffIds,
            })
          );

          broadcastPresence(targetSquadId);
          return;
        }

        if (!client.user || !client.squadId) {
          ws.send(
            JSON.stringify({
              type: 'auth_error',
              error: 'Authentication required before sending live updates',
            })
          );
          return;
        }

        if (msg.type === 'mutations' && Array.isArray(msg.mutations)) {
          const result = await cloudSquadRepo.applyMutations(
            client.squadId,
            msg.mutations,
            msg.staffMember
          );
          if (!result) return;

          ws.send(
            JSON.stringify({
              type: 'ack',
              squadId: client.squadId,
              clientMutationIds: msg.mutations.map((m: DeltaMutation) => m.clientMutationId),
              seq: result.currentSeq,
              version: result.version,
              updatedAt: result.updatedAt,
            })
          );

          if (result.appliedEntries.length > 0) {
            broadcastToRoom(
              client.squadId,
              {
                type: 'delta',
                squadId: client.squadId,
                profileId: client.squadId,
                seq: result.currentSeq,
                version: result.version,
                updatedAt: result.updatedAt,
                entries: result.appliedEntries,
                author: msg.staffMember,
                newActivity: result.newActivityFeedItems[0],
              },
              ws
            );
          }
          return;
        }

        if (msg.type === 'chat' && msg.message) {
          const saved = await cloudSquadRepo.addChatMessage(client.squadId, msg.message);
          if (saved) {
            broadcastToRoom(client.squadId, {
              type: 'chat_message',
              squadId: client.squadId,
              profileId: client.squadId,
              message: saved,
            });
          }
        }
      } catch (err) {
        console.warn('[WS] Failed processing message:', err);
      }
    });

    ws.on('close', () => {
      removeWsClientFromRooms(client);
    });

    ws.on('error', () => {
      removeWsClientFromRooms(client);
    });
  });

  const wsHeartbeat = setInterval(() => {
    for (const client of wsClients) {
      if (!client.isAlive) {
        try {
          client.ws.terminate();
        } catch {}
        removeWsClientFromRooms(client);
        continue;
      }
      client.isAlive = false;
      try {
        client.ws.ping();
      } catch {}
    }
  }, 25000);
  wsHeartbeat.unref?.();

  if (!isProduction) {
    let viteMiddleware: ((req: Request, res: Response, next: (err?: any) => void) => void) | null =
      null;
    let viteInitError: Error | null = null;

    const viteReadyPromise = (async () => {
      try {
        if (process.env.DISABLE_HMR === undefined) {
          process.env.DISABLE_HMR = 'true';
        }
        const { createServer: createViteServer } = await import('vite');
        const enableHmr = process.env.DISABLE_HMR === 'false';
        const vite = await createViteServer({
          server: {
            middlewareMode: enableHmr ? { server: httpServer } : true,
            hmr: enableHmr ? undefined : false,
            ws: enableHmr ? undefined : false,
            watch: enableHmr ? {} : null,
          },
          appType: 'spa',
        });
        viteMiddleware = vite.middlewares;
        console.log('[Touchline Coach] Mounted Vite dev middleware.');
      } catch (err) {
        viteInitError = err instanceof Error ? err : new Error(String(err));
        console.error('[Touchline Coach] Error mounting Vite dev middleware', err);
      }
    })();

    const DISABLE_HMR_CLIENT_STUB = `
const sheetsMap = new Map();
let lastInsertedStyle;

export function updateStyle(id, content) {
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement('style');
    style.setAttribute('type', 'text/css');
    style.setAttribute('data-vite-dev-id', id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => { lastInsertedStyle = void 0; }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement('afterend', style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  const style = sheetsMap.get(id);
  if (style) {
    style.remove();
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (url[0] !== '.' && url[0] !== '/') return url;
  const pathname = url.replace(/[?#].*$/, '');
  const { search, hash } = new URL(url, 'http://vite.dev');
  return \`\${pathname}?\${queryToInject}\${search ? '&' + search.slice(1) : ''}\${hash || ''}\`;
}

const { HTMLElement = class {} } = globalThis;
export class ErrorOverlay extends HTMLElement {}
`;

    app.use(async (req, res, next) => {
      if (req.path === '/healthz' || req.path.startsWith('/api/')) {
        return next();
      }
      if (req.path === '/@vite/client' && process.env.DISABLE_HMR !== 'false') {
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        return res.status(200).send(DISABLE_HMR_CLIENT_STUB);
      }
      await viteReadyPromise;
      if (viteMiddleware) {
        return viteMiddleware(req, res, next);
      }
      if (fs.existsSync(DIST_DIR)) {
        return express.static(DIST_DIR)(req, res, next);
      }
      if (viteInitError) {
        return res.status(500).send(`Vite dev middleware failed to initialize: ${viteInitError.message}`);
      }
      return next();
    });
  } else {
    if (fs.existsSync(DIST_DIR)) {
      app.use(
        express.static(DIST_DIR, {
          maxAge: '1d',
          setHeaders: (res, filePath) => {
            if (filePath.endsWith('sw.js') || filePath.endsWith('.webmanifest')) {
              res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            }
          },
        })
      );

      app.get('*', (_req, res) => {
        res.sendFile(path.join(DIST_DIR, 'index.html'));
      });
    } else {
      app.get('*', (_req, res) => {
        res.status(200).send(`
          <!DOCTYPE html>
          <html>
            <head><title>Touchline Coach</title></head>
            <body style="background:#000;color:#fff;font-family:sans-serif;display:flex;align-items:center;justify-content:center;height:100vh;margin:0;">
              <div style="text-align:center;">
                <h1>Touchline Coach</h1>
                <p>Building production assets... Please refresh in a few moments.</p>
              </div>
            </body>
          </html>
        `);
      });
    }
  }

  httpServer.on('error', (err: NodeJS.ErrnoException) => {
    console.error(`[Touchline Coach] Server failed to listen on ${HOST}:${PORT}:`, err.message);
    process.exit(1);
  });

  httpServer.listen(PORT, HOST, () => {
    console.log(`[Touchline Coach] Cloud SQL + WebSocket Server listening on http://${HOST}:${PORT}`);
  });
}

startServer();
