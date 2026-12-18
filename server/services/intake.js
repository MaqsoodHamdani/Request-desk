// Creating requests: from the New request form, or from an incoming message.
import { tx } from '../db/connection.js';
import { CATEGORIES } from '../domain/categories.js';
import { badRequest } from './errors.js';
import { findDuplicate } from './duplicates.js';
import { modeAt } from '../domain/targets.js';

export function classifiedReason(t) {
  if (t.levelSource === 'safety_rule') return `${t.reasons[0].text}. Danger words always mean Emergency.`;
  if (t.levelSource === 'model') return `AI is ${t.aiConfidence}% sure. Category: ${CATEGORIES[t.category].label}.`;
  const text = `${t.reasons.map((r) => r.text).join(' · ')}. Base score ${t.baseScore}.`;
  return t.modelFailure ? `${text} AI unavailable (${t.modelFailure}); ranked by keyword rules.` : text;
}

export function makeIntake({ db, repos, triage, clock, away }) {
  /**
   * @param {{text: string, channel: string, propertyId?: number|null, tenantId?: number|null,
   *          sender?: string|null, receivedAt?: string, externalId?: string|null, unread?: boolean}} input
   * @param {{id: number}|null} actor staff member, or null for an incoming message
   * @returns {Promise<{requestId: number, repeated: boolean}>} repeated: this exact message was already handled
   */
  async function create(input, actor) {
    const { text, channel, sender = null, externalId = null, unread = false } = input;
    const existing = () => externalId && repos.requests.findByExternalId(channel, externalId);
    if (existing()) return { requestId: existing(), repeated: true };

    let { propertyId = null, tenantId = null } = input;

    const tenant = tenantId ? repos.tenants.get(tenantId) : null;
    if (tenantId && !tenant) throw badRequest('That tenant does not exist', 'tenantId');
    if (propertyId && !repos.properties.get(propertyId)) throw badRequest('That property does not exist', 'propertyId');
    if (tenant && propertyId && tenant.propertyId !== propertyId) {
      throw badRequest('That tenant does not live at this property', 'tenantId');
    }
    propertyId = propertyId ?? tenant?.propertyId ?? null;
    const receivedAt = input.receivedAt ?? clock.now().toISOString();

    const t = await triage.triage({ text, unread, propertyId, tenantId, receivedAt });

    // The main person is away: it becomes theirs now, so whoever covers sees it at once and it is theirs on return.
    const place = propertyId && repos.properties.get(propertyId);
    const cover = place?.mainStaffId && away.standIn(place.mainStaffId);
    const covered = Boolean(cover) && cover !== place.mainStaffId;
    // The mode it arrives in stays with it: a later switch does not move its time limits.
    const mode = modeAt(repos.modePeriods.list(), receivedAt, place ? place.country : null);

    return tx(db, () => {
      // Look again: a second copy may have been saved while AI was answering.
      if (existing()) return { requestId: existing(), repeated: true };
      const duplicateOf = findDuplicate(repos, {
        propertyId, tenantId, sender, category: t.category, vague: t.category === 'general' && Boolean(t.needsCheck),
      });
      const id = repos.requests.insert({
        propertyId, tenantId, channel, sender, rawText: text,
        summary: t.summary, category: t.category, categorySource: t.categorySource,
        level: t.level, levelSource: t.levelSource, aiConfidence: t.aiConfidence, safetyHazard: t.safetyHazard, needsCheck: t.needsCheck,
        baseScore: t.baseScore, reasons: t.reasons, status: 'new', receivedAt, triageNote: t.triageNote,
        externalId, duplicateOf, assigneeId: covered ? place.mainStaffId : null, mode,
      });
      repos.activity.insert({ requestId: id, actorId: actor?.id ?? null, type: 'created', toValue: channel, createdAt: receivedAt });
      repos.activity.insert({
        requestId: id, actorId: null, type: 'classified', toValue: t.level,
        reason: classifiedReason(t), createdAt: receivedAt,
      });
      if (covered) {
        repos.activity.insert({ requestId: id, actorId: null, type: 'assigned', toValue: place.mainName, reason: `Away, so ${repos.staff.get(cover).name} covers`, createdAt: receivedAt });
      }
      if (duplicateOf) {
        repos.activity.insert({ requestId: id, actorId: null, type: 'duplicate_flagged', toValue: String(duplicateOf), createdAt: receivedAt });
      }
      return { requestId: id, repeated: false };
    });
  }

  /** A message from a channel: match the sender to a tenant, or to a property staff linked them to before, then create. */
  async function createFromMessage(msg) {
    const tenant = repos.tenants.findByContact(msg.from);
    return create({
      text: msg.text, channel: msg.channel, sender: msg.from,
      tenantId: tenant?.id ?? null, propertyId: tenant ? null : repos.knownSenders.propertyOf(msg.from), externalId: msg.externalId, unread: msg.unread,
    }, null);
  }

  return { create, createFromMessage };
}
