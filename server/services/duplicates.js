// Finds an open request that a new one may be repeating. Staff decide; nothing is joined automatically.
import { contactKey } from '../db/repos.js';

/**
 * Same property and same category. When the property is unknown, or the category
 * is General (too broad to compare), the same person must have sent both.
 * @returns {number|null} the oldest matching open request
 */
export function findDuplicate(repos, { propertyId, tenantId, sender, category }) {
  const key = contactKey(sender);
  const samePerson = (r) => Boolean((tenantId && r.tenantId === tenantId) || (key && contactKey(r.sender) === key));
  const match = repos.requests.openInCategory(category).find((r) =>
    (propertyId && category !== 'general' ? r.propertyId === propertyId : samePerson(r)));
  return match?.id ?? null;
}
