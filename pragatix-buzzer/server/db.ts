import Database from 'better-sqlite3';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const dataDir = path.resolve(process.cwd(), 'data');
if (!fs.existsSync(dataDir)) {
  fs.mkdirSync(dataDir, { recursive: true });
}

const dbPath = process.env.DATABASE_PATH
  ? path.resolve(process.env.DATABASE_PATH)
  : path.join(dataDir, 'pragatix-buzzer.db');

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS hosts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS host_sessions (
      token TEXT PRIMARY KEY,
      host_id INTEGER NOT NULL REFERENCES hosts(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS groups (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      round_status TEXT NOT NULL DEFAULT 'waiting',
      current_round INTEGER NOT NULL DEFAULT 1,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS teams (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      pin TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      UNIQUE(group_id, pin)
    );

    CREATE TABLE IF NOT EXISTS team_sessions (
      token TEXT PRIMARY KEY,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS round_buzzes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      round_number INTEGER NOT NULL,
      team_id INTEGER NOT NULL REFERENCES teams(id) ON DELETE CASCADE,
      team_name TEXT NOT NULL,
      rank INTEGER NOT NULL,
      delta_ms REAL NOT NULL,
      buzzed_at INTEGER NOT NULL,
      UNIQUE(group_id, round_number, team_id)
    );

    CREATE TABLE IF NOT EXISTS round_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      group_id INTEGER NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
      round_number INTEGER NOT NULL,
      winner_team_id INTEGER REFERENCES teams(id) ON DELETE SET NULL,
      winner_team_name TEXT NOT NULL,
      total_buzzes INTEGER NOT NULL DEFAULT 1,
      recorded_at INTEGER NOT NULL,
      UNIQUE(group_id, round_number)
    );
  `);

  seedSampleData();
}

export function generateUniquePinForGroup(groupId: number): string {
  const existingRows = db
    .prepare('SELECT pin FROM teams WHERE group_id = ?')
    .all(groupId) as Array<{ pin: string }>;
  const used = new Set(existingRows.map((r) => r.pin));

  for (let attempt = 0; attempt < 200; attempt++) {
    const num = crypto.randomInt(1000, 10000);
    const candidate = String(num);
    if (!used.has(candidate)) {
      return candidate;
    }
  }

  for (let n = 0; n < 10000; n++) {
    const candidate = String(n).padStart(4, '0');
    if (!used.has(candidate)) {
      return candidate;
    }
  }

  throw new Error('No available 4-digit PINs remaining in this group');
}

function seedSampleData(): void {
  const countRow = db.prepare('SELECT COUNT(*) as cnt FROM groups').get() as { cnt: number };
  if (countRow.cnt > 0) {
    return;
  }

  const now = Date.now();
  const insertGroup = db.prepare(
    "INSERT INTO groups (name, round_status, current_round, created_at) VALUES (?, 'waiting', 1, ?)"
  );
  const insertTeam = db.prepare(
    'INSERT INTO teams (group_id, name, pin, created_at) VALUES (?, ?, ?, ?)'
  );

  const tx = db.transaction(() => {
    const res = insertGroup.run('Group 1', now);
    const groupId = Number(res.lastInsertRowid);
    const sampleNames = ['Team 1', 'Team 2', 'Team 3', 'Team 4'];
    for (const teamName of sampleNames) {
      const pin = generateUniquePinForGroup(groupId);
      insertTeam.run(groupId, teamName, pin, now);
    }
  });

  tx();
}
