// Short notes about a property, a tenant or a vendor. An invoicing note is one about a property or a vendor.
import { badRequest, notFound } from './errors.js';

/** @returns {{id: number, body: string, author: object|null, createdAt: string, vendor: object|null}} */
export const toNote = (n) => ({
  id: n.id,
  body: n.body,
  author: n.authorId ? { id: n.authorId, name: n.authorName } : null,
  createdAt: n.createdAt,
  vendor: n.contractorId ? { id: n.contractorId, name: n.contractorName } : null,
});

/** Splits live notes into ordinary ones and invoicing exceptions. */
export const splitNotes = (rows) => ({
  notes: rows.filter((n) => !n.invoicing).map(toNote),
  invoicing: rows.filter((n) => n.invoicing).map(toNote),
});

const SUBJECT = { property: 'propertyId', tenant: 'tenantId', vendor: 'vendorId' };

export function makeNotes({ repos, clock }) {
  const exists = {
    propertyId: (id) => repos.properties.get(id), tenantId: (id) => repos.tenants.get(id), vendorId: (id) => repos.contractors.get(id),
  };

  /** Throws unless the note is about exactly one thing that its type allows. */
  function check({ type, ...about }) {
    const given = Object.values(SUBJECT).filter((k) => about[k]);
    const allowed = type === 'invoicing' ? ['propertyId', 'vendorId'] : [SUBJECT[type]];
    if (given.length !== 1 || !allowed.includes(given[0])) throw badRequest('Choose what the note is about', 'type');
    if (!exists[given[0]](about[given[0]])) throw badRequest('What the note is about does not exist', given[0]);
  }

  /**
   * Runs inside the caller's transaction, if there is one.
   * @param {{type: 'property'|'tenant'|'vendor'|'invoicing', body: string, propertyId?: number, tenantId?: number, vendorId?: number, sourceRequestId?: number}} note
   */
  function add({ type, body, propertyId = null, tenantId = null, vendorId = null, sourceRequestId = null }, actor) {
    check({ type, propertyId, tenantId, vendorId });
    const id = repos.notes.insert({
      propertyId, tenantId, contractorId: vendorId, invoicing: type === 'invoicing', body, authorId: actor.id, sourceRequestId, createdAt: clock.now().toISOString(),
    });
    return toNote(repos.notes.get(id));
  }

  /** The note leaves the pages but stays in the database, with who removed it. */
  function remove(id, actor) {
    const n = repos.notes.get(id);
    if (!n || n.removedAt) throw notFound('That note was already removed');
    repos.notes.update(id, { removedAt: clock.now().toISOString(), removedBy: actor.id });
  }

  return { add, remove };
}
