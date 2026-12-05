import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import {
  clearHostSessionCookie,
  createHostSession,
  createTeamSession,
  deleteHostSession,
  hashPassword,
  requireHost,
  resolveHostTokenFromRequest,
  setHostSessionCookie,
  verifyHostToken,
  verifyPassword,
  verifyTeamToken,
} from './server/auth.ts';
import type { HostRequest } from './server/auth.ts';
import {
  applyHostRoundAction,
  attachBuzzerWebSocket,
  broadcastGroupUpdate,
  broadcastHostSummaries,
  broadcastPublicGroups,
  getHostGroupDetail,
  getHostGroupSummaries,
  getPublicGroups,
  getTeamStateView,
  notifyGroupDeleted,
  notifyTeamRemoved,
} from './server/buzzerEngine.ts';
import { db, generateUniquePinForGroup, initDatabase } from './server/db.ts';

initDatabase();

const app = express();
app.set('trust proxy', 1);
app.use(express.json({ limit: '64kb' }));

function parseIdParam(raw: string | string[] | undefined): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const num = Number(raw);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
}

// ---------- Public & Auth Routes ----------

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, timestamp: Date.now() });
});

app.get('/api/groups', (_req, res) => {
  res.json({ groups: getPublicGroups() });
});

app.get('/api/auth/status', (req, res) => {
  const hostCountRow = db.prepare('SELECT COUNT(*) as cnt FROM hosts').get() as { cnt: number };
  const hostExists = hostCountRow.cnt > 0;
  const token = resolveHostTokenFromRequest(req);
  const hostAuth = verifyHostToken(token);
  res.json({
    hostExists,
    authenticated: Boolean(hostAuth),
    username: hostAuth?.username ?? null,
  });
});

app.post('/api/auth/setup', (req, res) => {
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  if (rawUsername.length < 2 || rawUsername.length > 32) {
    res.status(400).json({ error: 'Username must be between 2 and 32 characters.' });
    return;
  }
  if (rawPassword.length < 6 || rawPassword.length > 128) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }

  const setupTx = db.transaction(() => {
    const countRow = db.prepare('SELECT COUNT(*) as cnt FROM hosts').get() as { cnt: number };
    if (countRow.cnt > 0) {
      return null;
    }
    const passwordHash = hashPassword(rawPassword);
    const info = db
      .prepare('INSERT INTO hosts (username, password_hash, created_at) VALUES (?, ?, ?)')
      .run(rawUsername, passwordHash, Date.now());
    return Number(info.lastInsertRowid);
  });

  const hostId = setupTx();
  if (hostId === null) {
    res.status(409).json({ error: 'Host account already exists. Please sign in.' });
    return;
  }

  const token = createHostSession(hostId);
  setHostSessionCookie(req, res, token);
  res.status(201).json({ token, username: rawUsername });
});

app.post('/api/auth/login', (req, res) => {
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const rawPassword = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!rawUsername || !rawPassword) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const host = db
    .prepare('SELECT id, username, password_hash as passwordHash FROM hosts WHERE LOWER(username) = LOWER(?)')
    .get(rawUsername) as { id: number; username: string; passwordHash: string } | undefined;

  if (!host || !verifyPassword(rawPassword, host.passwordHash)) {
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  const token = createHostSession(host.id);
  setHostSessionCookie(req, res, token);
  res.json({ token, username: host.username });
});

app.post('/api/auth/logout', (req, res) => {
  const token = resolveHostTokenFromRequest(req);
  if (token) {
    deleteHostSession(token);
  }
  clearHostSessionCookie(req, res);
  res.json({ ok: true });
});

app.post('/api/auth/change-password', requireHost, (req: HostRequest, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (newPassword.length < 6 || newPassword.length > 128) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }

  const hostAuth = req.hostAuth!;
  const host = db
    .prepare('SELECT id, password_hash as passwordHash FROM hosts WHERE id = ?')
    .get(hostAuth.hostId) as { id: number; passwordHash: string } | undefined;

  if (!host || !verifyPassword(currentPassword, host.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  const nextHash = hashPassword(newPassword);
  const nextToken = db.transaction(() => {
    db.prepare('UPDATE hosts SET password_hash = ? WHERE id = ?').run(nextHash, host.id);
    db.prepare('DELETE FROM host_sessions WHERE host_id = ?').run(host.id);
    return createHostSession(host.id);
  })();

  setHostSessionCookie(req, res, nextToken);
  res.json({ ok: true, token: nextToken });
});

app.post('/api/auth/update-account', requireHost, (req: HostRequest, res) => {
  const currentPassword = typeof req.body?.currentPassword === 'string' ? req.body.currentPassword : '';
  const rawUsername = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const newPassword = typeof req.body?.newPassword === 'string' ? req.body.newPassword : '';

  if (!currentPassword) {
    res.status(400).json({ error: 'Current password is required to save account changes.' });
    return;
  }
  if (rawUsername.length < 2 || rawUsername.length > 32) {
    res.status(400).json({ error: 'Username must be between 2 and 32 characters.' });
    return;
  }
  if (newPassword && (newPassword.length < 6 || newPassword.length > 128)) {
    res.status(400).json({ error: 'New password must be at least 6 characters.' });
    return;
  }

  const hostAuth = req.hostAuth!;
  const host = db
    .prepare('SELECT id, username, password_hash as passwordHash FROM hosts WHERE id = ?')
    .get(hostAuth.hostId) as { id: number; username: string; passwordHash: string } | undefined;

  if (!host || !verifyPassword(currentPassword, host.passwordHash)) {
    res.status(401).json({ error: 'Current password is incorrect.' });
    return;
  }

  const conflict = db
    .prepare('SELECT id FROM hosts WHERE LOWER(username) = LOWER(?) AND id != ?')
    .get(rawUsername, host.id);
  if (conflict) {
    res.status(409).json({ error: 'That username is already in use.' });
    return;
  }

  const nextHash = newPassword ? hashPassword(newPassword) : host.passwordHash;
  const nextToken = db.transaction(() => {
    db.prepare('UPDATE hosts SET username = ?, password_hash = ? WHERE id = ?').run(
      rawUsername,
      nextHash,
      host.id
    );
    db.prepare('DELETE FROM host_sessions WHERE host_id = ?').run(host.id);
    return createHostSession(host.id);
  })();

  setHostSessionCookie(req, res, nextToken);
  res.json({ ok: true, username: rawUsername, token: nextToken });
});

// ---------- Team Auth Routes ----------

app.post('/api/team/login', (req, res) => {
  const groupId = Number(req.body?.groupId);
  const pin = typeof req.body?.pin === 'string' ? req.body.pin.trim() : '';

  if (!Number.isSafeInteger(groupId) || groupId <= 0) {
    res.status(400).json({ error: 'Please select a valid group.' });
    return;
  }
  if (!/^\d{4}$/.test(pin)) {
    res.status(400).json({ error: 'Enter a valid 4-digit team PIN.' });
    return;
  }

  const team = db
    .prepare(
      `SELECT t.id, t.name, t.group_id as groupId, g.name as groupName
       FROM teams t
       JOIN groups g ON g.id = t.group_id
       WHERE t.group_id = ? AND t.pin = ?`
    )
    .get(groupId, pin) as
    | { id: number; name: string; groupId: number; groupName: string }
    | undefined;

  if (!team) {
    res.status(401).json({ error: 'Incorrect PIN for the selected group.' });
    return;
  }

  const teamToken = createTeamSession(team.id, team.groupId);
  const state = getTeamStateView(team.groupId, team.id);
  res.json({ teamToken, state });
});

app.get('/api/team/session', (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  const session = verifyTeamToken(token);
  if (!session) {
    res.status(401).json({ error: 'Team session invalid or expired.' });
    return;
  }
  const state = getTeamStateView(session.groupId, session.teamId);
  if (!state) {
    res.status(401).json({ error: 'Team no longer exists.' });
    return;
  }
  res.json({ state });
});

app.post('/api/team/logout', (req, res) => {
  const authHeader = req.headers.authorization;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : null;
  if (token) {
    db.prepare('DELETE FROM team_sessions WHERE token = ?').run(token);
  }
  res.json({ ok: true });
});

// ---------- Protected Host Routes ----------

app.get('/api/host/groups', requireHost, (_req, res) => {
  res.json({ groups: getHostGroupSummaries() });
});

app.post('/api/host/groups', requireHost, (req, res) => {
  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM groups').get() as { cnt: number };
  const name = rawName || `Group ${countRow.cnt + 1}`;

  if (name.length > 60) {
    res.status(400).json({ error: 'Group name must be 60 characters or less.' });
    return;
  }

  const info = db
    .prepare("INSERT INTO groups (name, round_status, current_round, created_at) VALUES (?, 'waiting', 1, ?)")
    .run(name, Date.now());
  const groupId = Number(info.lastInsertRowid);

  broadcastHostSummaries();
  broadcastPublicGroups();
  res.status(201).json({ detail: getHostGroupDetail(groupId) });
});

app.patch('/api/host/groups/:groupId', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  if (!groupId || !name || name.length > 60) {
    res.status(400).json({ error: 'Valid group ID and name (1-60 chars) are required.' });
    return;
  }
  const info = db.prepare('UPDATE groups SET name = ? WHERE id = ?').run(name, groupId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  broadcastGroupUpdate(groupId);
  broadcastPublicGroups();
  res.json({ detail: getHostGroupDetail(groupId) });
});

app.delete('/api/host/groups/:groupId', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  if (!groupId) {
    res.status(400).json({ error: 'Invalid group ID.' });
    return;
  }
  const info = db.prepare('DELETE FROM groups WHERE id = ?').run(groupId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  notifyGroupDeleted(groupId);
  res.json({ ok: true });
});

app.get('/api/host/groups/:groupId', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  if (!groupId) {
    res.status(400).json({ error: 'Invalid group ID.' });
    return;
  }
  const detail = getHostGroupDetail(groupId);
  if (!detail) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  res.json({ detail });
});

app.post('/api/host/groups/:groupId/teams', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  if (!groupId) {
    res.status(400).json({ error: 'Invalid group ID.' });
    return;
  }

  const groupExists = db.prepare('SELECT id FROM groups WHERE id = ?').get(groupId);
  if (!groupExists) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }

  const rawName = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
  const countRow = db
    .prepare('SELECT COUNT(*) as cnt FROM teams WHERE group_id = ?')
    .get(groupId) as { cnt: number };
  const name = rawName || `Team ${countRow.cnt + 1}`;

  if (name.length > 48) {
    res.status(400).json({ error: 'Team name must be 48 characters or less.' });
    return;
  }

  const pin = generateUniquePinForGroup(groupId);
  db.prepare('INSERT INTO teams (group_id, name, pin, created_at) VALUES (?, ?, ?, ?)').run(
    groupId,
    name,
    pin,
    Date.now()
  );

  broadcastGroupUpdate(groupId);
  broadcastPublicGroups();
  res.status(201).json({ detail: getHostGroupDetail(groupId) });
});

app.patch('/api/host/groups/:groupId/teams/:teamId', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  const teamId = parseIdParam(req.params.teamId);
  if (!groupId || !teamId) {
    res.status(400).json({ error: 'Invalid group or team ID.' });
    return;
  }

  const existing = db
    .prepare('SELECT id, name, pin FROM teams WHERE id = ? AND group_id = ?')
    .get(teamId, groupId) as { id: number; name: string; pin: string } | undefined;

  if (!existing) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }

  const nextName =
    typeof req.body?.name === 'string' ? req.body.name.trim() : existing.name;
  const nextPin =
    typeof req.body?.pin === 'string' ? req.body.pin.trim() : existing.pin;

  if (!nextName || nextName.length > 48) {
    res.status(400).json({ error: 'Team name must be 1-48 characters.' });
    return;
  }
  if (!/^\d{4}$/.test(nextPin)) {
    res.status(400).json({ error: 'PIN must be exactly 4 digits (e.g. 0429).' });
    return;
  }

  const conflict = db
    .prepare('SELECT id FROM teams WHERE group_id = ? AND pin = ? AND id != ?')
    .get(groupId, nextPin, teamId);

  if (conflict) {
    res.status(409).json({ error: `PIN ${nextPin} is already used by another team in this group.` });
    return;
  }

  db.transaction(() => {
    db.prepare('UPDATE teams SET name = ?, pin = ? WHERE id = ? AND group_id = ?').run(
      nextName,
      nextPin,
      teamId,
      groupId
    );
    db.prepare('UPDATE round_buzzes SET team_name = ? WHERE group_id = ? AND team_id = ?').run(
      nextName,
      groupId,
      teamId
    );
  })();

  broadcastGroupUpdate(groupId);
  res.json({ detail: getHostGroupDetail(groupId) });
});

app.post('/api/host/groups/:groupId/teams/:teamId/regenerate-pin', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  const teamId = parseIdParam(req.params.teamId);
  if (!groupId || !teamId) {
    res.status(400).json({ error: 'Invalid group or team ID.' });
    return;
  }

  const existing = db
    .prepare('SELECT id FROM teams WHERE id = ? AND group_id = ?')
    .get(teamId, groupId);
  if (!existing) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }

  const pin = generateUniquePinForGroup(groupId);
  db.prepare('UPDATE teams SET pin = ? WHERE id = ? AND group_id = ?').run(pin, teamId, groupId);
  broadcastGroupUpdate(groupId);
  res.json({ detail: getHostGroupDetail(groupId), pin });
});

app.delete('/api/host/groups/:groupId/teams/:teamId', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  const teamId = parseIdParam(req.params.teamId);
  if (!groupId || !teamId) {
    res.status(400).json({ error: 'Invalid group or team ID.' });
    return;
  }

  const info = db
    .prepare('DELETE FROM teams WHERE id = ? AND group_id = ?')
    .run(teamId, groupId);
  if (info.changes === 0) {
    res.status(404).json({ error: 'Team not found.' });
    return;
  }

  notifyTeamRemoved(groupId, teamId);
  res.json({ detail: getHostGroupDetail(groupId) });
});

app.post('/api/host/groups/:groupId/round/:action', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  const action = req.params.action;
  if (
    !groupId ||
    (action !== 'start' &&
      action !== 'lock' &&
      action !== 'unlock' &&
      action !== 'next' &&
      action !== 'hold')
  ) {
    res.status(400).json({ error: 'Invalid group ID or round action.' });
    return;
  }

  const detail = applyHostRoundAction(groupId, action);
  if (!detail) {
    res.status(404).json({ error: 'Group not found.' });
    return;
  }
  res.json({ detail });
});

app.delete('/api/host/groups/:groupId/history', requireHost, (req, res) => {
  const groupId = parseIdParam(req.params.groupId);
  if (!groupId) {
    res.status(400).json({ error: 'Invalid group ID.' });
    return;
  }
  db.prepare('DELETE FROM round_history WHERE group_id = ?').run(groupId);
  broadcastGroupUpdate(groupId);
  res.json({ detail: getHostGroupDetail(groupId) });
});

// ---------- Server & Vite / Static Setup ----------

const port = Number(process.env.PORT) || 3000;
const server = http.createServer(app);
attachBuzzerWebSocket(server);

const isProd = process.env.NODE_ENV === 'production';

async function startServer() {
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  server.listen(port, '0.0.0.0', () => {
    console.log(`PragatiX Buzzer server listening on http://0.0.0.0:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
