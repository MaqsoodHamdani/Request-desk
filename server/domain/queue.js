// Queue order: level first, then danger to life (emergencies only), then total score, then oldest first.
// Waiting time only reorders within a level; it never changes the level (T2).
import { LEVELS, WAITING } from './weights.js';

const HOUR = 3600_000;

// Danger words that mean someone can get hurt. Points say how much a fault matters, not how dangerous it is.
const TO_LIFE = new Set(['person', 'gas', 'carbon_monoxide', 'fire', 'electrical', 'trapped']);
export const dangerToLife = (r) => r.level === 'emergency' && TO_LIFE.has(r.safetyHazard);

export function waitingPoints(receivedAt, now) {
  const hours = Math.floor((new Date(now) - new Date(receivedAt)) / HOUR);
  return Math.min(WAITING.max, Math.max(0, hours) * WAITING.pointsPerHour);
}

export function waitingReason(receivedAt, now) {
  const points = waitingPoints(receivedAt, now);
  if (!points) return null;
  const hours = Math.floor((new Date(now) - new Date(receivedAt)) / HOUR);
  const text = hours < 48 ? `Waiting ${hours} h` : `Waiting ${Math.floor(hours / 24)} days`;
  return { text, points };
}

/**
 * Adds waitingPoints and totalScore, and returns a new sorted array.
 * @template {{level: string, baseScore: number, receivedAt: string, safetyHazard?: string|null}} T
 * @param {T[]} items
 */
export function sortQueue(items, now) {
  return items
    .map((it) => {
      const wp = waitingPoints(it.receivedAt, now);
      return { ...it, waitingPoints: wp, totalScore: it.baseScore + wp };
    })
    .sort((a, b) =>
      LEVELS.indexOf(a.level) - LEVELS.indexOf(b.level) ||
      dangerToLife(b) - dangerToLife(a) ||
      b.totalScore - a.totalScore ||
      new Date(a.receivedAt) - new Date(b.receivedAt));
}
