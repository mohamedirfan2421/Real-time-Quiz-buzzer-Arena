import { db, initDatabase } from './db.ts';

initDatabase();

const result = db.transaction(() => {
  db.prepare('DELETE FROM host_sessions').run();
  return db.prepare('DELETE FROM hosts').run();
})();

console.log(`Cleared ${result.changes} host account(s). Open Host Login to create a new host account.`);
