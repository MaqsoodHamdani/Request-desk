// npm start: open (and if empty, seed) the database, then serve on one port.
import { createServer } from 'node:http';
import { config } from './config.js';
import { openDb } from './db/connection.js';
import { seed } from './db/seed.js';
import { createApp } from './app.js';
import { createLlm } from './providers/llm/index.js';
import { createMessaging } from './providers/messaging/index.js';
import { createMail } from './providers/mail/index.js';

const db = openDb(config.dbFile);
if (!db.prepare('SELECT COUNT(*) AS n FROM staff').get().n) {
  await seed(db);
  console.log(`Created and seeded ${config.dbFile}`);
}

const handle = createApp({ db, config, llm: createLlm(config), messaging: createMessaging(), mail: createMail(config) });
handle.tick();
setInterval(handle.tick, 30_000);

createServer(handle).listen(config.port, config.host, () => {
  console.log(`Request desk on http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${config.port}`);
  const ai = { anthropic: 'on (Claude)', mock: `mock (${config.mockLlmMode})`, none: 'off, keyword rules rank requests' }[config.llmProvider];
  const mail = config.reviewerEmail && config.smtpUrl ? `sent to ${config.reviewerEmail}` : 'simulated, see the Outbox page';
  console.log(`AI: ${ai}\nEmail: ${mail}`);
});
