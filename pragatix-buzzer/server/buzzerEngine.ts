import type { IncomingMessage } from 'node:http';
import type { Server as HttpServer } from 'node:http';
import { WebSocketServer, WebSocket } from 'ws';
import {
  HOST_COOKIE_NAME,
  parseCookieHeader,
  verifyHostToken,
  verifyTeamToken,
} from './auth.ts';
import { db } from './db.ts';
import type {
  BuzzEntry,
  HostGroupDetail,
  HostGroupSummary,
  HostTeamView,
  PublicGroup,
  RoundHistoryEntry,
  RoundStatus,
  TeamStateView,
} from '../src/types.ts';

interface ClientMeta {
  role: 'unauthenticated' | 'host' | 'team' | 'lobby';
  hostId?: number;
  watchedGroupId?: number | null;
  teamId?: number;
  groupId?: number;
  isAlive: boolean;
}

const roundOpenedHrNs = new Map<number, bigint>();
const firstBuzzHrNs = new Map<number, bigint>();

const hostSockets = new Set<WebSocket>();
const lobbySockets = new Set<WebSocket>();
const teamSocketsByGroup = new Map<number, Map<number, Set<WebSocket>>>();
const clientMeta = new WeakMap<WebSocket, ClientMeta>();

function sendJson(ws: WebSocket, payload: unknown): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

export function getPublicGroups(): PublicGroup[] {
  const rows = db
    .prepare(
      `SELECT g.id, g.name, g.round_status as roundStatus, g.current_round as currentRound,
              COUNT(t.id) as teamCount
       FROM groups g
       LEFT JOIN teams t ON t.group_id = g.id
       GROUP BY g.id
       ORDER BY g.id ASC`
    )
    .all() as Array<{
    id: number;
    name: string;
    roundStatus: RoundStatus;
    currentRound: number;
    teamCount: number;
  }>;
  return rows;
}

export function isTeamConnected(groupId: number, teamId: number): boolean {
  const groupMap = teamSocketsByGroup.get(groupId);
  if (!groupMap) return false;
  const set = groupMap.get(teamId);
  return Boolean(set && set.size > 0);
}

export function getHostGroupSummaries(): HostGroupSummary[] {
  const groups = getPublicGroups();
  return groups.map((g) => {
    const teams = db
      .prepare('SELECT id FROM teams WHERE group_id = ?')
      .all(g.id) as Array<{ id: number }>;
    let connectedCount = 0;
    for (const t of teams) {
      if (isTeamConnected(g.id, t.id)) connectedCount++;
    }
    const buzzes = db
      .prepare(
        `SELECT team_name as teamName, rank
         FROM round_buzzes
         WHERE group_id = ? AND round_number = ?
         ORDER BY rank ASC`
      )
      .all(g.id, g.currentRound) as Array<{ teamName: string; rank: number }>;

    return {
      ...g,
      connectedCount,
      buzzedCount: buzzes.length,
      firstWinnerName: buzzes[0]?.teamName ?? null,
    };
  });
}

export function getHostGroupDetail(groupId: number): HostGroupDetail | null {
  const group = db
    .prepare(
      'SELECT id, name, round_status as roundStatus, current_round as currentRound FROM groups WHERE id = ?'
    )
    .get(groupId) as
    | { id: number; name: string; roundStatus: RoundStatus; currentRound: number }
    | undefined;

  if (!group) return null;

  const teams = db
    .prepare('SELECT id, group_id as groupId, name, pin FROM teams WHERE group_id = ? ORDER BY id ASC')
    .all(groupId) as Array<{ id: number; groupId: number; name: string; pin: string }>;

  const buzzes = db
    .prepare(
      `SELECT team_id as teamId, team_name as teamName, rank, delta_ms as deltaMs, buzzed_at as serverTimestamp
       FROM round_buzzes
       WHERE group_id = ? AND round_number = ?
       ORDER BY rank ASC`
    )
    .all(groupId, group.currentRound) as BuzzEntry[];

  const buzzMap = new Map<number, BuzzEntry>();
  for (const b of buzzes) {
    buzzMap.set(b.teamId, b);
  }

  const teamViews: HostTeamView[] = teams.map((t) => {
    const b = buzzMap.get(t.id);
    return {
      id: t.id,
      groupId: t.groupId,
      name: t.name,
      pin: t.pin,
      connected: isTeamConnected(groupId, t.id),
      buzzRank: b ? b.rank : null,
      deltaMs: b ? b.deltaMs : null,
    };
  });

  const history = db
    .prepare(
      `SELECT id, group_id as groupId, round_number as roundNumber,
              winner_team_id as winnerTeamId, winner_team_name as winnerTeamName,
              total_buzzes as totalBuzzes, recorded_at as recordedAt
       FROM round_history
       WHERE group_id = ?
       ORDER BY round_number DESC
       LIMIT 100`
    )
    .all(groupId) as RoundHistoryEntry[];

  return {
    id: group.id,
    name: group.name,
    roundStatus: group.roundStatus,
    currentRound: group.currentRound,
    teams: teamViews,
    buzzes,
    history,
  };
}

export function getTeamStateView(groupId: number, teamId: number): TeamStateView | null {
  const row = db
    .prepare(
      `SELECT g.id as groupId, g.name as groupName, g.round_status as roundStatus, g.current_round as currentRound,
              t.id as teamId, t.name as teamName
       FROM teams t
       JOIN groups g ON g.id = t.group_id
       WHERE t.id = ? AND g.id = ?`
    )
    .get(teamId, groupId) as
    | {
        groupId: number;
        groupName: string;
        roundStatus: RoundStatus;
        currentRound: number;
        teamId: number;
        teamName: string;
      }
    | undefined;

  if (!row) return null;

  const buzzes = db
    .prepare(
      `SELECT team_id as teamId, team_name as teamName, rank, delta_ms as deltaMs, buzzed_at as serverTimestamp
       FROM round_buzzes
       WHERE group_id = ? AND round_number = ?
       ORDER BY rank ASC`
    )
    .all(groupId, row.currentRound) as BuzzEntry[];

  const myBuzz = buzzes.find((b) => b.teamId === teamId) ?? null;
  const firstBuzz = buzzes[0] ?? null;

  return {
    groupId: row.groupId,
    groupName: row.groupName,
    teamId: row.teamId,
    teamName: row.teamName,
    roundStatus: row.roundStatus,
    currentRound: row.currentRound,
    myBuzzRank: myBuzz ? myBuzz.rank : null,
    myDeltaMs: myBuzz ? myBuzz.deltaMs : null,
    firstBuzzTeamName: firstBuzz ? firstBuzz.teamName : null,
    firstBuzzTeamId: firstBuzz ? firstBuzz.teamId : null,
    totalBuzzes: buzzes.length,
    buzzes,
  };
}

export function broadcastPublicGroups(): void {
  const groups = getPublicGroups();
  for (const ws of lobbySockets) {
    sendJson(ws, { type: 'lobby:groups', groups });
  }
}

export function broadcastHostSummaries(): void {
  const groups = getHostGroupSummaries();
  for (const ws of hostSockets) {
    sendJson(ws, { type: 'host:groups', groups });
  }
}

export function broadcastGroupUpdate(
  groupId: number,
  eventTag?: { kind: 'first_buzz'; teamId: number; teamName: string; roundNumber: number } | { kind: 'round_reset' } | { kind: 'round_opened' }
): void {
  const hostDetail = getHostGroupDetail(groupId);
  if (hostDetail) {
    for (const ws of hostSockets) {
      const meta = clientMeta.get(ws);
      if (meta?.watchedGroupId === groupId) {
        sendJson(ws, {
          type: 'host:group_detail',
          detail: hostDetail,
          eventTag: eventTag ?? null,
        });
      }
    }
  }

  const groupMap = teamSocketsByGroup.get(groupId);
  if (groupMap) {
    for (const [teamId, sockets] of groupMap.entries()) {
      const state = getTeamStateView(groupId, teamId);
      if (!state) continue;
      for (const ws of sockets) {
        sendJson(ws, {
          type: 'team:state',
          state,
          eventTag: eventTag ?? null,
        });
      }
    }
  }

  broadcastHostSummaries();
}

export function notifyGroupDeleted(groupId: number): void {
  const groupMap = teamSocketsByGroup.get(groupId);
  if (groupMap) {
    for (const sockets of groupMap.values()) {
      for (const ws of sockets) {
        sendJson(ws, { type: 'team:kicked', reason: 'Group was deleted by the host.' });
        ws.close(4001, 'Group deleted');
      }
    }
    teamSocketsByGroup.delete(groupId);
  }
  roundOpenedHrNs.delete(groupId);
  firstBuzzHrNs.delete(groupId);

  for (const ws of hostSockets) {
    const meta = clientMeta.get(ws);
    if (meta?.watchedGroupId === groupId) {
      meta.watchedGroupId = null;
      sendJson(ws, { type: 'host:group_deleted', groupId });
    }
  }

  broadcastHostSummaries();
  broadcastPublicGroups();
}

export function notifyTeamRemoved(groupId: number, teamId: number): void {
  const groupMap = teamSocketsByGroup.get(groupId);
  if (groupMap) {
    const sockets = groupMap.get(teamId);
    if (sockets) {
      for (const ws of sockets) {
        sendJson(ws, { type: 'team:kicked', reason: 'Your team was removed by the host.' });
        ws.close(4002, 'Team removed');
      }
      groupMap.delete(teamId);
    }
  }
  broadcastGroupUpdate(groupId);
  broadcastPublicGroups();
}

export function applyHostRoundAction(
  groupId: number,
  action: 'start' | 'lock' | 'unlock' | 'next' | 'hold'
): HostGroupDetail | null {
  const group = db
    .prepare('SELECT id, round_status as roundStatus, current_round as currentRound FROM groups WHERE id = ?')
    .get(groupId) as { id: number; roundStatus: RoundStatus; currentRound: number } | undefined;

  if (!group) return null;

  let eventTag:
    | { kind: 'round_reset' }
    | { kind: 'round_opened' }
    | undefined;

  if (action === 'start' || action === 'unlock') {
    if (group.roundStatus !== 'open') {
      db.prepare("UPDATE groups SET round_status = 'open' WHERE id = ?").run(groupId);
      if (!roundOpenedHrNs.has(groupId)) {
        roundOpenedHrNs.set(groupId, process.hrtime.bigint());
      }
      eventTag = { kind: 'round_opened' };
    }
  } else if (action === 'lock') {
    db.prepare("UPDATE groups SET round_status = 'locked' WHERE id = ?").run(groupId);
  } else if (action === 'next' || action === 'hold') {
    const nextRound = group.currentRound + 1;
    const nextStatus: RoundStatus = action === 'hold' ? 'waiting' : 'open';
    const tx = db.transaction(() => {
      db.prepare('UPDATE groups SET current_round = ?, round_status = ? WHERE id = ?').run(
        nextRound,
        nextStatus,
        groupId
      );
      db.prepare('DELETE FROM round_buzzes WHERE group_id = ? AND round_number = ?').run(
        groupId,
        nextRound
      );
    });
    tx();
    firstBuzzHrNs.delete(groupId);
    if (nextStatus === 'open') {
      roundOpenedHrNs.set(groupId, process.hrtime.bigint());
    } else {
      roundOpenedHrNs.delete(groupId);
    }
    eventTag = { kind: 'round_reset' };
  }

  broadcastGroupUpdate(groupId, eventTag);
  broadcastPublicGroups();
  return getHostGroupDetail(groupId);
}

const recordAtomicBuzz = db.transaction((groupId: number, teamId: number, nowHrNs: bigint, nowWallMs: number) => {
  const group = db
    .prepare('SELECT round_status as roundStatus, current_round as currentRound FROM groups WHERE id = ?')
    .get(groupId) as { roundStatus: RoundStatus; currentRound: number } | undefined;

  if (!group) {
    return { accepted: false as const, reason: 'group_not_found' as const };
  }
  if (group.roundStatus !== 'open') {
    return {
      accepted: false as const,
      reason: group.roundStatus === 'waiting' ? ('not_started' as const) : ('locked' as const),
    };
  }

  const team = db
    .prepare('SELECT id, name FROM teams WHERE id = ? AND group_id = ?')
    .get(teamId, groupId) as { id: number; name: string } | undefined;

  if (!team) {
    return { accepted: false as const, reason: 'team_not_found' as const };
  }

  const existing = db
    .prepare(
      'SELECT rank FROM round_buzzes WHERE group_id = ? AND round_number = ? AND team_id = ?'
    )
    .get(groupId, group.currentRound, teamId) as { rank: number } | undefined;

  if (existing) {
    return { accepted: false as const, reason: 'already_buzzed' as const };
  }

  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM round_buzzes WHERE group_id = ? AND round_number = ?')
    .get(groupId, group.currentRound) as { cnt: number };

  const rank = countRow.cnt + 1;

  let deltaMs = 0;
  if (rank === 1) {
    firstBuzzHrNs.set(groupId, nowHrNs);
    deltaMs = 0;
  } else {
    const firstHr = firstBuzzHrNs.get(groupId);
    if (firstHr !== undefined) {
      const diffTenthsMs = Number((nowHrNs - firstHr) / 100000n);
      deltaMs = Math.max(0.1, diffTenthsMs / 10);
    } else {
      const firstRow = db
        .prepare(
          'SELECT buzzed_at as buzzedAt FROM round_buzzes WHERE group_id = ? AND round_number = ? AND rank = 1'
        )
        .get(groupId, group.currentRound) as { buzzedAt: number } | undefined;
      deltaMs = firstRow ? Math.max(1, nowWallMs - firstRow.buzzedAt) : 1;
    }
  }

  db.prepare(
    `INSERT INTO round_buzzes (group_id, round_number, team_id, team_name, rank, delta_ms, buzzed_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`
  ).run(groupId, group.currentRound, team.id, team.name, rank, deltaMs, nowWallMs);

  if (rank === 1) {
    db.prepare(
      `INSERT INTO round_history (group_id, round_number, winner_team_id, winner_team_name, total_buzzes, recorded_at)
       VALUES (?, ?, ?, ?, 1, ?)
       ON CONFLICT(group_id, round_number) DO UPDATE SET
         winner_team_id = excluded.winner_team_id,
         winner_team_name = excluded.winner_team_name,
         total_buzzes = excluded.total_buzzes,
         recorded_at = excluded.recorded_at`
    ).run(groupId, group.currentRound, team.id, team.name, nowWallMs);
  } else {
    db.prepare(
      'UPDATE round_history SET total_buzzes = ? WHERE group_id = ? AND round_number = ?'
    ).run(rank, groupId, group.currentRound);
  }

  return {
    accepted: true as const,
    rank,
    deltaMs,
    teamId: team.id,
    teamName: team.name,
    roundNumber: group.currentRound,
  };
});

function registerTeamSocket(ws: WebSocket, groupId: number, teamId: number): void {
  let groupMap = teamSocketsByGroup.get(groupId);
  if (!groupMap) {
    groupMap = new Map();
    teamSocketsByGroup.set(groupId, groupMap);
  }
  let set = groupMap.get(teamId);
  if (!set) {
    set = new Set();
    groupMap.set(teamId, set);
  }
  set.add(ws);
}

function cleanupSocket(ws: WebSocket): void {
  const meta = clientMeta.get(ws);
  if (!meta) return;

  if (meta.role === 'host') {
    hostSockets.delete(ws);
  } else if (meta.role === 'lobby') {
    lobbySockets.delete(ws);
  } else if (meta.role === 'team' && meta.groupId !== undefined && meta.teamId !== undefined) {
    const groupMap = teamSocketsByGroup.get(meta.groupId);
    if (groupMap) {
      const set = groupMap.get(meta.teamId);
      if (set) {
        set.delete(ws);
        if (set.size === 0) {
          groupMap.delete(meta.teamId);
        }
      }
      if (groupMap.size === 0) {
        teamSocketsByGroup.delete(meta.groupId);
      }
    }
    broadcastGroupUpdate(meta.groupId);
  }
}

export function attachBuzzerWebSocket(server: HttpServer): void {
  const wss = new WebSocketServer({ server, path: '/ws' });

  const heartbeatInterval = setInterval(() => {
    for (const ws of wss.clients) {
      const meta = clientMeta.get(ws);
      if (!meta) continue;
      if (!meta.isAlive) {
        cleanupSocket(ws);
        ws.terminate();
        continue;
      }
      meta.isAlive = false;
      ws.ping();
    }
  }, 20000);

  wss.on('close', () => {
    clearInterval(heartbeatInterval);
  });

  wss.on('connection', (ws: WebSocket, req: IncomingMessage) => {
    clientMeta.set(ws, { role: 'unauthenticated', isAlive: true });

    ws.on('pong', () => {
      const meta = clientMeta.get(ws);
      if (meta) meta.isAlive = true;
    });

    ws.on('close', () => {
      cleanupSocket(ws);
    });

    ws.on('error', () => {
      cleanupSocket(ws);
    });

    ws.on('message', (raw) => {
      let msg: Record<string, unknown>;
      try {
        msg = JSON.parse(raw.toString()) as Record<string, unknown>;
      } catch {
        return;
      }

      const meta = clientMeta.get(ws);
      if (!meta) return;

      const type = msg.type;

      if (type === 'ping') {
        sendJson(ws, { type: 'pong', serverTime: Date.now() });
        return;
      }

      if (type === 'auth:lobby') {
        cleanupSocket(ws);
        meta.role = 'lobby';
        lobbySockets.add(ws);
        sendJson(ws, { type: 'lobby:groups', groups: getPublicGroups() });
        return;
      }

      if (type === 'auth:host') {
        const tokenFromMsg = typeof msg.token === 'string' ? msg.token : null;
        const tokenFromCookie = parseCookieHeader(req.headers.cookie, HOST_COOKIE_NAME);
        const hostAuth = verifyHostToken(tokenFromMsg || tokenFromCookie);
        if (!hostAuth) {
          sendJson(ws, { type: 'auth:error', error: 'Unauthorized host session' });
          return;
        }
        cleanupSocket(ws);
        meta.role = 'host';
        meta.hostId = hostAuth.hostId;
        meta.watchedGroupId = typeof msg.groupId === 'number' ? msg.groupId : null;
        hostSockets.add(ws);

        sendJson(ws, { type: 'host:groups', groups: getHostGroupSummaries() });
        if (meta.watchedGroupId) {
          const detail = getHostGroupDetail(meta.watchedGroupId);
          if (detail) {
            sendJson(ws, { type: 'host:group_detail', detail, eventTag: null });
          }
        }
        return;
      }

      if (type === 'host:watch_group') {
        if (meta.role !== 'host') return;
        const groupId = typeof msg.groupId === 'number' ? msg.groupId : null;
        meta.watchedGroupId = groupId;
        if (groupId !== null) {
          const detail = getHostGroupDetail(groupId);
          if (detail) {
            sendJson(ws, { type: 'host:group_detail', detail, eventTag: null });
          }
        }
        return;
      }

      if (type === 'host:round_action') {
        if (meta.role !== 'host') return;
        const groupId = typeof msg.groupId === 'number' ? msg.groupId : null;
        const action = msg.action;
        if (
          groupId !== null &&
          (action === 'start' ||
            action === 'lock' ||
            action === 'unlock' ||
            action === 'next' ||
            action === 'hold')
        ) {
          applyHostRoundAction(groupId, action);
        }
        return;
      }

      if (type === 'auth:team') {
        const teamToken = typeof msg.teamToken === 'string' ? msg.teamToken : null;
        const session = verifyTeamToken(teamToken);
        if (!session) {
          sendJson(ws, { type: 'team:kicked', reason: 'Session expired or team removed.' });
          return;
        }
        cleanupSocket(ws);
        meta.role = 'team';
        meta.groupId = session.groupId;
        meta.teamId = session.teamId;
        registerTeamSocket(ws, session.groupId, session.teamId);

        const state = getTeamStateView(session.groupId, session.teamId);
        if (state) {
          sendJson(ws, { type: 'team:state', state, eventTag: null });
        }
        broadcastGroupUpdate(session.groupId);
        return;
      }

      if (type === 'team:buzz') {
        if (meta.role !== 'team' || meta.groupId === undefined || meta.teamId === undefined) {
          sendJson(ws, { type: 'buzz:rejected', reason: 'unauthenticated' });
          return;
        }
        const nowHrNs = process.hrtime.bigint();
        const nowWallMs = Date.now();
        const result = recordAtomicBuzz(meta.groupId, meta.teamId, nowHrNs, nowWallMs);

        if (!result.accepted) {
          sendJson(ws, { type: 'buzz:rejected', reason: result.reason });
          return;
        }

        const eventTag =
          result.rank === 1
            ? {
                kind: 'first_buzz' as const,
                teamId: result.teamId,
                teamName: result.teamName,
                roundNumber: result.roundNumber,
              }
            : undefined;

        broadcastGroupUpdate(meta.groupId, eventTag);
        return;
      }
    });
  });
}
