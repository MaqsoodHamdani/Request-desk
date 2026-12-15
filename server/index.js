// npm start: open (and if empty, seed) the database, then serve on one port.
import { createServer } from 'node:http';
import { config } from './config.js';
import { openDb } from './db/connection.js';
import { seed } from './db/seed.js';
import { createApp } from './app.js';
import { createLlm } from './providers/llm/index.js';
import { createMessaging } from './providers/messaging/index.js';

const db = openDb(config.dbFile);
if (!db.prepare('SELECT COUNT(*) AS n FROM staff').get().n) {
  await seed(db);
  console.log(`Created and seeded ${config.dbFile}`);
}

const handle = createApp({ db, config, llm: createLlm(config), messaging: createMessaging(config) });

createServer(handle).listen(config.port, config.host, () => {
  console.log(`Request desk on http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${config.port}`);
  console.log(`Model: ${config.llmProvider}${config.llmProvider === 'mock' ? ` (${config.mockLlmMode})` : ''} · Messaging: ${config.messagingProvider} · Demo mode: ${config.demoMode ? 'on' : 'off'}`);
});
