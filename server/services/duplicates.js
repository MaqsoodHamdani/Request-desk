// Finds requests that a new one may be about. Staff decide; nothing is joined automatically.
import { contactKey } from '../db/repos.js';

const AFTER_CLOSING_DAYS = 14;
const samePersonAs = ({ tenantId, sender }) => {
  const key = contactKey(sender);
  return (r) => Boolean((tenantId && r.tenantId === tenantId) || (key && contactKey(r.sender) === key));
};

/**
 * Same property and same category. When the property is unknown, or the category
 * is General (too broad to compare), the same person must have sent both.
 * vague: the message doesn't say what it is about ("any news?", a photo), so it is probably about their latest request.
 * @returns {number|null} the oldest matching open request, or the latest for a vague message
 */
export function findDuplicate(repos, { propertyId, tenantId, sender, category, vague = false }) {
  const samePerson = samePersonAs({ tenantId, sender });
  const match = vague ? repos.requests.openOriginals().find(samePerson)
    : repos.requests.openInCategory(category).find((r) => (propertyId && category !== 'general' ? r.propertyId === propertyId : samePerson(r)));
  return match?.id ?? null;
}

/** A request from the same person that was finished shortly before this one came in: "It is still not fixed". */
export function findClosedBefore(repos, r) {
  const since = new Date(new Date(r.receivedAt) - AFTER_CLOSING_DAYS * 86400_000).toISOString();
  const samePerson = samePersonAs(r);
  return repos.requests.closedBetween(since, r.receivedAt)
    .find((c) => c.id !== r.id && samePerson(c) && (r.category === 'general' || c.category === r.category)) ?? null;
}
