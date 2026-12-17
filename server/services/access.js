// Who sees and changes a request. The one place this is decided: every route that shows or
// changes a request asks here, so lists, links, the bell and the property page always agree.
import { forbidden, notFound } from './errors.js';

/** A colleague's request that has started (or is done) is shown read only; a New one stays hidden. */
const STARTED = ['in_progress', 'waiting', 'closed'];

export function makeAccess({ away }) {
  /**
   * @param {{id: number, role: string}} staff
   * @param {{assigneeId: number|null, status: string}} r a request row
   * @returns {'change'|'read'|'none'} change: also listed for them. read: only from a property page or a link.
   */
  function access(staff, r) {
    if (staff.role === 'lead' || r.assigneeId === staff.id || away.covers(staff.id, r.assigneeId)) return 'change';
    if (!r.assigneeId) return 'change'; // anyone may take it; a done one is nobody else's either
    return STARTED.includes(r.status) ? 'read' : 'none';
  }

  /** 404, the same answer as for a request that does not exist. */
  function mustRead(staff, r) {
    if (!r || access(staff, r) === 'none') throw notFound('That request does not exist');
    return r;
  }

  function mustChange(staff, r) {
    if (mustRead(staff, r) && access(staff, r) === 'read') throw forbidden(`This request is ${r.assigneeName ?? 'someone else'}'s. You can read it, not change it`);
    return r;
  }

  return { access, mustRead, mustChange };
}
