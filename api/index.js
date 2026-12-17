// Vercel: the same server as npm start, as one function. Vercel serves the screens from dist/.
// ponytail: the database lives in this instance's temporary folder, so it starts again from the
// sample data when Vercel starts a new instance. Fine for a demo; a firm needs a hosted database.
import { boot } from '../server/boot.js';

const handle = await boot();
let checked = 0;

export default async function handler(req, res) {
  // vercel.json sends /api/<path> here as /api?path=<path>. Put the original address back.
  const url = new URL(req.url, 'http://localhost');
  if (!url.pathname.startsWith('/api/')) {
    const path = url.searchParams.get('path') ?? '';
    url.searchParams.delete('path');
    req.url = `/api/${path}${url.search}`;
  }
  // No timer runs between requests here, so the 30-second check for late requests runs on the next request.
  if (Date.now() - checked > 30_000) {
    checked = Date.now();
    await handle.tick();
  }
  return handle(req, res);
}
