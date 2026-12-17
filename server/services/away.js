// Someone is away until a date and a colleague covers. Nothing is moved: who covers is worked out
// each time from the clock, so on the first day back everything is theirs again by itself.
import { mayMove } from '../domain/people.js';
import { badRequest, forbidden, notFound } from './errors.js';

const YEAR = 366 * 24 * 3600_000;

export function makeAway({ repos, clock }) {
  const current = (staffId) => repos.absences.current(staffId, clock.now().toISOString());

  /** Who does this person's work now: they do, or whoever covers. A cover who is away has a cover too. */
  function standIn(staffId) {
    const a = current(staffId);
    return a ? standIn(a.coverId) : staffId; // never a circle: a cover can't be away when chosen
  }
  const covers = (staffId, otherId) => Boolean(otherId) && staffId !== otherId && standIn(otherId) === staffId;

  function staff() {
    const all = repos.staff.list();
    // A number only, so everyone gets it: an employee's own list holds no colleague's requests to count.
    const open = Map.groupBy(repos.requests.list('open'), (r) => r.assigneeId);
    const person = (id) => ({ id, name: all.find((s) => s.id === id).name });
    return all.map((s) => {
      const a = current(s.id);
      return {
        ...s, away: a ? { backAt: a.backAt, cover: person(standIn(s.id)) } : null,
        covers: all.filter((x) => covers(s.id, x.id)).map((x) => person(x.id)),
        openRequests: open.get(s.id)?.length ?? 0,
      };
    });
  }

  function mustChange(staffId, actor) {
    const who = repos.staff.get(staffId);
    if (!who) throw notFound('That staff member does not exist');
    if (!mayMove(actor, who.id)) throw forbidden(`Only ${who.name} or a team lead can change this`);
    return who;
  }

  /** @param {{coverId: number, backAt: string}} input backAt: when the first day back begins. Also changes an absence that has begun. */
  function set(staffId, { coverId, backAt: text }, actor) {
    const who = mustChange(staffId, actor);
    const cover = coverId && repos.staff.get(coverId);
    if (!cover || cover.id === who.id) throw badRequest('Choose a colleague to cover', 'coverId');
    if (current(cover.id)) throw badRequest(`${cover.name} is away too. Choose someone else`, 'coverId');
    const now = clock.now();
    const backAt = new Date(text);
    if (!(backAt > now)) throw badRequest('Choose a day after today', 'backAt');
    if (backAt - now > YEAR) throw badRequest('Choose a day within a year. For someone who leaves for good, use Hand over', 'backAt');
    const a = current(who.id);
    if (a) repos.absences.update(a.id, { coverId: cover.id, backAt: backAt.toISOString() });
    else repos.absences.insert({ staffId: who.id, coverId: cover.id, startedAt: now.toISOString(), backAt: backAt.toISOString() });
    return staff();
  }

  /** Back earlier than planned. */
  function end(staffId, actor) {
    const who = mustChange(staffId, actor);
    const a = current(who.id);
    if (!a) throw badRequest(`${who.name} is not away`);
    repos.absences.update(a.id, { backAt: clock.now().toISOString() });
    return staff();
  }

  const unseen = (staffId) => {
    const a = repos.absences.latest(staffId);
    return a && !a.seenAt && a.backAt <= clock.now().toISOString() ? a : null;
  };

  /** For someone who just came back: the last thing colleagues did to each of their requests. Null once they have seen it. */
  function missed(who) {
    const a = who && unseen(who.id);
    if (!a) return null;
    const entries = repos.activity.missedBy(who.id, a.startedAt, a.backAt);
    const count = (type) => entries.filter((e) => e.type === type).length;
    return {
      from: a.startedAt, to: a.backAt, cover: { id: a.coverId, name: repos.staff.get(a.coverId).name },
      arrived: count('created'), finished: count('closed'),
      changes: [...Map.groupBy(entries, (e) => e.requestId).values()].map(([e]) => ({
        id: e.id, type: e.type, fromValue: e.fromValue, toValue: e.toValue, reason: e.reason, createdAt: e.createdAt, actorName: e.actorName,
        request: { id: e.requestId, summary: e.requestSummary },
      })),
    };
  }
  function seen(who) {
    const a = unseen(who.id);
    if (a) repos.absences.update(a.id, { seenAt: clock.now().toISOString() });
  }

  return { standIn, covers, staff, set, end, missed, seen };
}
