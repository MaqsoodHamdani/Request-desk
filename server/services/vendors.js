// The vendors the firm works with. The database and the code call them contractors.
import { CATEGORIES } from '../domain/categories.js';
import { badRequest, notFound } from './errors.js';
import { splitNotes, toNote } from './notes.js';

export const tradeLabel = (trade) => CATEGORIES[trade]?.label ?? trade;

/** A finished job, as the vendor page, a tenant's history and "Fixed here before" show it. */
export const toJob = (j) => ({
  id: j.id, summary: j.summary, resolutionNote: j.resolutionNote, closedAt: j.closedAt,
  property: j.propertyId ? { id: j.propertyId, ref: j.propertyRef } : null,
  vendor: j.contractorId ? { id: j.contractorId, name: j.contractorName } : null,
  handledBy: j.handledById ? { id: j.handledById, name: j.handledByName } : null,
});

const toVendor = (v) => ({
  id: v.id, name: v.name, trade: v.trade, tradeLabel: tradeLabel(v.trade), cities: v.cities, phone: v.phone, email: v.email,
  properties: v.properties, jobs: v.jobs, lastJobAt: v.lastJobAt,
});

export function makeVendors({ repos }) {
  const list = () => repos.contractors.listFull().map(toVendor);

  function get(id) {
    const v = repos.contractors.listFull().find((x) => x.id === id);
    if (!v) throw notFound('That vendor does not exist');
    const rows = repos.notes.forVendor(id);
    return {
      ...toVendor(v),
      ...splitNotes(rows.filter((n) => !n.removedAt)),
      removedNotes: rows.filter((n) => n.removedAt).map((n) => ({ ...toNote(n), removedAt: n.removedAt, removedBy: { id: n.removedBy, name: n.removerName } })),
      attached: repos.propertyVendors.ofVendor(id),
      pastJobs: repos.requests.pastJobs({ contractorId: id }).map(toJob),
    };
  }

  const check = (v) => { if (!v.phone && !v.email) throw badRequest('Add a phone number or an email', 'phone'); };

  function add(vendor) {
    check(vendor);
    return get(repos.contractors.insert(vendor));
  }

  function update(id, vendor) {
    check(vendor);
    if (!repos.contractors.get(id)) throw notFound('That vendor does not exist');
    repos.contractors.update(id, vendor);
    return get(id);
  }

  return { list, get, add, update };
}
