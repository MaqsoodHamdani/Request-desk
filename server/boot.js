// Opens (and if empty, seeds) the database and builds the app. Used by npm start and by Vercel (api/index.js).
import { config } from './config.js';
import { openDb } from './db/connection.js';
import { seed } from './db/seed.js';
import { createApp } from './app.js';
import { createLlm } from './providers/llm/index.js';
import { createMessaging } from './providers/messaging/index.js';
import { createMail } from './providers/mail/index.js';

export async function boot() {
  const db = openDb(config.dbFile);
  if (!db.prepare('SELECT COUNT(*) AS n FROM staff').get().n) {
    await seed(db);
    console.log(`Created and seeded ${config.dbFile}`);
  }
  return createApp({ db, config, llm: createLlm(config), messaging: createMessaging(), mail: createMail(config) });
}
