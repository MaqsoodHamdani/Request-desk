// The only file that knows the SQLite driver. Swap here for better-sqlite3 if
// node:sqlite ever proves unstable; the API is nearly the same.
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';

// 2: alerts, outbox, message ids, duplicates, hold reasons.
// 3: main and backup people, attached vendors, invoicing notes, property activity.
// 4, 5: decisions and rules.
// 6, 7: requests that need a check, how sure AI is, who checked.
// 8: alerts cleared by hand.
// 9: rules in plain words, and what AI said about them.
// 12: staff emails and sessions, for signing in.
// 13: operating modes.
// 14: seasonal staff, loans, rules by mode.
// 15: property uses.
// 16, 17: field staff, zones and visits; visits handed to a vendor.
// 18: two operating modes, Standard and Peak.
// 19: the decision about a visit's vendor.
// 20: visits the field team sent back.
const SCHEMA_VERSION = 20;

const SCHEMA = readFileSync(new URL('./schema.sql', import.meta.url), 'utf8');

/** @param {string} file a path, or ':memory:' for tests */
export function openDb(file) {
  const db = new DatabaseSync(file);
  const version = db.prepare('PRAGMA user_version').get().user_version;
  if (version !== SCHEMA_VERSION) {
    // ponytail: the database only holds sample data, so an old one is rebuilt.
    // Write real migrations before any firm's data goes in here.
    db.exec('PRAGMA foreign_keys = OFF');
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all();
    for (const { name } of tables) db.exec(`DROP TABLE "${name}"`);
    db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
  }
  db.exec('PRAGMA foreign_keys = ON; PRAGMA journal_mode = WAL;');
  db.exec(SCHEMA);
  return db;
}

/** Runs fn inside one transaction; rolls back if it throws. */
export function tx(db, fn) {
  db.exec('BEGIN');
  try {
    const out = fn();
    db.exec('COMMIT');
    return out;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}
