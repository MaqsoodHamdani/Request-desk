// Creating requests: from the New request form, or from an incoming message.
import { tx } from '../db/connection.js';
import { CATEGORIES } from '../domain/categories.js';
import { badRequest } from './errors.js';

export function classifiedReason(t) {
  const parts = [CATEGORIES[t.category].label, ...t.reasons.slice(1).map((r) => r.text)];
  if (t.level === 'emergency') parts.unshift(t.reasons[0].text);
  let text = `${parts.join(' · ')}. Base score ${t.baseScore}.`;
  if (t.categorySource === 'model') text += ' Category suggested by the model.';
  if (t.modelFailure) text += ` Suggestion service unavailable (${t.modelFailure}); ranked by rules only.`;
  return text;
}

export function makeIntake({ db, repos, triage, clock }) {
  /**
   * @param {{text: string, channel: string, propertyId?: number|null, tenantId?: number|null,
   *          sender?: string|null, receivedAt?: string}} input
   * @param {{id: number}|null} actor staff member, or null for an incoming message
   * @returns {Promise<number>} the new request id
   */
  async function create(input, actor) {
    const { text, channel, sender = null } = input;
    let { propertyId = null, tenantId = null } = input;

    const tenant = tenantId ? repos.tenants.get(tenantId) : null;
    if (tenantId && !tenant) throw badRequest('That tenant does not exist', 'tenantId');
    if (propertyId && !repos.properties.get(propertyId)) throw badRequest('That property does not exist', 'propertyId');
    if (tenant && propertyId && tenant.propertyId !== propertyId) {
      throw badRequest('That tenant does not live at this property', 'tenantId');
    }
    propertyId = propertyId ?? tenant?.propertyId ?? null;
    const receivedAt = input.receivedAt ?? clock().toISOString();

    const t = await triage.triage({ text, propertyId, tenantId, receivedAt });

    return tx(db, () => {
      const id = repos.requests.insert({
        propertyId, tenantId, channel, sender, rawText: text,
        summary: t.summary, category: t.category, categorySource: t.categorySource,
        level: t.level, levelSource: t.levelSource, safetyHazard: t.safetyHazard,
        baseScore: t.baseScore, reasons: t.reasons, status: 'new', receivedAt, triageNote: t.triageNote,
      });
      repos.activity.insert({ requestId: id, actorId: actor?.id ?? null, type: 'created', toValue: channel, createdAt: receivedAt });
      repos.activity.insert({
        requestId: id, actorId: null, type: 'classified', toValue: t.level,
        reason: classifiedReason(t), createdAt: receivedAt,
      });
      return id;
    });
  }

  /** A standard message from a messaging provider: match the sender, then create. */
  async function createFromMessage(msg) {
    const tenant = repos.tenants.findByContact(msg.from);
    return create({
      text: msg.text, channel: msg.channel, sender: msg.from,
      tenantId: tenant?.id ?? null, receivedAt: msg.receivedAt ?? undefined,
    }, null);
  }

  return { create, createFromMessage };
}
