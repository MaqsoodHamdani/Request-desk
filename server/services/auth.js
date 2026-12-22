// Signing in and out. A session is a random token in a cookie; only its hash is stored.
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { AppError, unauthorized } from './errors.js';

export const SESSION_HOURS = 12;
const MAX_FAILS = 5;
const WAIT_MS = 60_000;

const sha256 = (text) => createHash('sha256').update(text).digest();
const hashOf = (token) => sha256(token).toString('hex');

/**
 * Times are real time (Date.now), not the demo clock: skipping ahead must not sign anyone out.
 * @param {{repos: object, password: string, active?: (staff: object) => boolean, nowMs?: () => number}} deps active: false once a seasonal person's last day has passed
 */
export function makeAuth({ repos, password, active = () => true, nowMs = Date.now }) {
  // ponytail: failures are counted in memory, so a restart forgets them. Enough for one server.
  // An entry is forgotten a minute after its last failure, so typos and unknown emails don't pile up.
  const fails = new Map();

  /** @returns {{token: string, staff: object}} */
  function login(email, typed) {
    const key = String(email ?? '').trim().toLowerCase();
    for (const [k, v] of fails) if (nowMs() - v.at > WAIT_MS) fails.delete(k); // old failures are forgotten
    const f = fails.get(key);
    if (f?.until > nowMs()) throw new AppError(429, 'too_many', 'Too many tries. Wait a minute and try again');
    const staff = key && repos.staff.accountByEmail(key);
    // Compare digests, so different lengths take the same time.
    if (!staff || !timingSafeEqual(sha256(String(typed ?? '')), sha256(password))) {
      const count = (f && !f.until ? f.count : 0) + 1;
      fails.set(key, count >= MAX_FAILS ? { count: 0, until: nowMs() + WAIT_MS, at: nowMs() } : { count, at: nowMs() });
      throw unauthorized('Email or password is wrong');
    }
    fails.delete(key);
    if (!active(staff)) throw unauthorized(`${staff.name}'s last day has passed`);
    repos.sessions.removeExpired(nowMs());
    const token = randomBytes(32).toString('base64url');
    repos.sessions.insert({ tokenHash: hashOf(token), staffId: staff.id, expiresAt: nowMs() + SESSION_HOURS * 3600_000 });
    return { token, staff };
  }

  /** The person signed in with this token, or null. */
  function staffFor(token) {
    if (!token) return null;
    const s = repos.sessions.get(hashOf(token));
    const staff = s && s.expiresAt > nowMs() ? repos.staff.account(s.staffId) : null;
    return staff && active(staff) ? staff : null;
  }

  const logout = (token) => { if (token) repos.sessions.remove(hashOf(token)); };

  return { login, staffFor, logout };
}
