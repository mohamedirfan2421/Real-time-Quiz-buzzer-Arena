import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { db } from './db.ts';

export const HOST_COOKIE_NAME = 'pragatix_host_session';
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface AuthenticatedHost {
  hostId: number;
  username: string;
  token: string;
}

export interface HostRequest extends Request {
  hostAuth?: AuthenticatedHost;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  const actualBuf = crypto.scryptSync(password, salt, 64);
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

export function createHostSession(hostId: number): string {
  const token = crypto.randomBytes(32).toString('hex');
  const now = Date.now();
  db.prepare(
    'INSERT INTO host_sessions (token, host_id, created_at, expires_at) VALUES (?, ?, ?, ?)'
  ).run(token, hostId, now, now + SESSION_TTL_MS);
  return token;
}

export function deleteHostSession(token: string): void {
  db.prepare('DELETE FROM host_sessions WHERE token = ?').run(token);
}

export function parseCookieHeader(cookieHeader: string | undefined, name: string): string | null {
  if (!cookieHeader) return null;
  const pairs = cookieHeader.split(';');
  for (const pair of pairs) {
    const idx = pair.indexOf('=');
    if (idx === -1) continue;
    const key = pair.slice(0, idx).trim();
    if (key === name) {
      return decodeURIComponent(pair.slice(idx + 1).trim());
    }
  }
  return null;
}

export function resolveHostTokenFromRequest(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    const bearer = authHeader.slice(7).trim();
    if (bearer) return bearer;
  }
  return parseCookieHeader(req.headers.cookie, HOST_COOKIE_NAME);
}

export function verifyHostToken(token: string | null): AuthenticatedHost | null {
  if (!token) return null;
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT hs.token, hs.host_id as hostId, hs.expires_at as expiresAt, h.username
       FROM host_sessions hs
       JOIN hosts h ON h.id = hs.host_id
       WHERE hs.token = ?`
    )
    .get(token) as
    | { token: string; hostId: number; expiresAt: number; username: string }
    | undefined;

  if (!row) return null;
  if (row.expiresAt < now) {
    db.prepare('DELETE FROM host_sessions WHERE token = ?').run(token);
    return null;
  }
  return {
    hostId: row.hostId,
    username: row.username,
    token: row.token,
  };
}

export function setHostSessionCookie(req: Request, res: Response, token: string): void {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = req.secure || forwardedProto.includes('https');
  const attrs = [
    `${HOST_COOKIE_NAME}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    `Max-Age=${Math.floor(SESSION_TTL_MS / 1000)}`,
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function clearHostSessionCookie(req: Request, res: Response): void {
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').toLowerCase();
  const isHttps = req.secure || forwardedProto.includes('https');
  const attrs = [
    `${HOST_COOKIE_NAME}=`,
    'Path=/',
    'HttpOnly',
    'Max-Age=0',
  ];
  if (isHttps) {
    attrs.push('Secure', 'SameSite=None', 'Partitioned');
  } else {
    attrs.push('SameSite=Lax');
  }
  res.setHeader('Set-Cookie', attrs.join('; '));
}

export function requireHost(req: HostRequest, res: Response, next: NextFunction): void {
  const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method.toUpperCase());
  const hasBearer = Boolean(req.headers.authorization?.startsWith('Bearer '));

  if (isMutation && !hasBearer) {
    const customHeader = req.headers['x-requested-with'];
    const origin = req.headers.origin;
    const expectedHost = String(req.headers['x-forwarded-host'] || req.headers.host || '');
    let originMatches = false;
    if (origin && expectedHost) {
      try {
        originMatches = new URL(origin).host === expectedHost;
      } catch {
        originMatches = false;
      }
    }
    if (!customHeader && !originMatches) {
      res.status(403).json({ error: 'Invalid request origin' });
      return;
    }
  }

  const token = resolveHostTokenFromRequest(req);
  const hostAuth = verifyHostToken(token);
  if (!hostAuth) {
    res.status(401).json({ error: 'Host authentication required' });
    return;
  }
  req.hostAuth = hostAuth;
  next();
}

export function createTeamSession(teamId: number, groupId: number): string {
  const token = crypto.randomBytes(24).toString('hex');
  db.prepare(
    'INSERT INTO team_sessions (token, team_id, group_id, created_at) VALUES (?, ?, ?, ?)'
  ).run(token, teamId, groupId, Date.now());
  return token;
}

export function verifyTeamToken(token: string | null): {
  token: string;
  teamId: number;
  groupId: number;
  teamName: string;
  groupName: string;
} | null {
  if (!token) return null;
  const row = db
    .prepare(
      `SELECT ts.token, ts.team_id as teamId, ts.group_id as groupId,
              t.name as teamName, g.name as groupName
       FROM team_sessions ts
       JOIN teams t ON t.id = ts.team_id
       JOIN groups g ON g.id = ts.group_id
       WHERE ts.token = ?`
    )
    .get(token) as
    | {
        token: string;
        teamId: number;
        groupId: number;
        teamName: string;
        groupName: string;
      }
    | undefined;

  return row ?? null;
}
