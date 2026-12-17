// npm start: open (and if empty, seed) the database, then serve on one port.
import { createServer } from 'node:http';
import { config } from './config.js';
import { boot } from './boot.js';

const handle = await boot();
handle.tick();
setInterval(handle.tick, 30_000);

createServer(handle).listen(config.port, config.host, () => {
  console.log(`Request desk on http://${config.host === '127.0.0.1' ? 'localhost' : config.host}:${config.port}`);
  const ai = { anthropic: 'on (Claude)', mock: `mock (${config.mockLlmMode})`, none: 'off, keyword rules rank requests' }[config.llmProvider];
  const mail = config.reviewerEmail && config.smtpUrl ? `sent to ${config.reviewerEmail}` : 'simulated, see the Outbox page';
  console.log(`AI: ${ai}\nEmail: ${mail}`);
});
