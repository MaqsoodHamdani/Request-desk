// Seasonal staff: a last working day, set by the team lead. Properties handed to them are loans:
// the day after their last day, each goes back to whoever had it, and their open requests follow.
import { tx } from '../db/connection.js';
import { localDate } from '../domain/targets.js';
import { ZONES } from '../domain/weights.js';
import { badRequest, conflict, forbidden, notFound } from './errors.js';
import { isDay } from './modes.js';

const ROLE = { main: ['mainStaffId', 'Main person'], backup: ['backupStaffId', 'Backup'], assignee: ['assigneeId', 'Request'] };

export function makeSeasons({ db, repos, clock }) {
  // ponytail: one date for the whole firm, in Lisbon. A Madrid colleague's last day ends an hour later there.
  const today = () => localDate(clock.now(), 'PT');
  const hasLeft = (s) => Boolean(s?.endsOn && s.endsOn < today());
  const active = (s) => Boolean(s) && !hasLeft(s);

  const mustLead = (actor, what) => { if (actor.role !== 'lead') throw forbidden(`Only a team lead can ${what}`); };

  function setLastDay(staffId, endsOn, actor) {
    mustLead(actor, 'set a last day');
    const who = repos.staff.account(staffId);
    if (!who) throw notFound('That staff member does not exist');
    if (who.role === 'lead') throw badRequest('A team lead has no last day here', 'endsOn');
    if (endsOn !== null && !isDay(endsOn)) throw badRequest('Give the last day as a date', 'endsOn');
    if (endsOn !== null && endsOn < today()) throw badRequest('The last day can\'t be in the past', 'endsOn');
    if (endsOn !== null && who.startsOn && endsOn < who.startsOn) throw badRequest('The last day comes before the first', 'endsOn');
    // The app never takes planned work off someone by itself: the office moves it first.
    const after = endsOn === null || who.role !== 'field' ? 0 : repos.staff.visitsAfter(staffId, endsOn);
    if (after) throw conflict(`${who.name} has ${after} visit${after === 1 ? '' : 's'} planned after that day. Change the plan for ${after === 1 ? 'it' : 'them'} first`);
    repos.staff.update(staffId, { endsOn });
    return { id: staffId, endsOn };
  }

  /** The Team page: everyone, with their first and last day. Only the team lead sees it. */
  function team(actor) {
    mustLead(actor, 'see the team');
    return { zones: Object.entries(ZONES).map(([key, z]) => ({ key, label: z.label })), people: people() };
  }
  function people() {
    return repos.staff.everyone().map((s) => ({
      id: s.id, name: s.name, email: s.email, role: s.role, startsOn: s.startsOn, endsOn: s.endsOn, left: hasLeft(s),
      ...(s.role === 'field' && { skill: s.skill, zoneLabel: ZONES[s.homeZone]?.label ?? s.homeZone, hoursPerDay: s.hoursPerDay }),
    }));
  }

  /** Adds a coordinator or a field person. A last day makes them seasonal; a first day only counts for the field team's plan. */
  function add({ name, email, role, skill, homeZone, hoursPerDay, startsOn, endsOn }, actor) {
    mustLead(actor, 'add someone to the team');
    email = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw badRequest('Give an email address', 'email');
    if (repos.staff.accountByEmail(email)) throw conflict('Someone already signs in with that email');
    for (const [v, f, label] of [[startsOn, 'startsOn', 'first'], [endsOn, 'endsOn', 'last']]) if (v != null && !isDay(v)) throw badRequest(`Give the ${label} day as a date`, f);
    if (endsOn != null && endsOn < today()) throw badRequest('The last day can\'t be in the past', 'endsOn');
    if (startsOn != null && endsOn != null && endsOn < startsOn) throw badRequest('The last day comes before the first', 'endsOn');
    const field = role === 'field';
    if (field && !ZONES[homeZone]) throw badRequest('Choose where their day starts', 'homeZone');
    const id = repos.staff.insert({
      name: name.trim(), email, role, endsOn: endsOn ?? null,
      startsOn: field ? startsOn ?? null : null, skill: field ? skill : null, homeZone: field ? homeZone : null, hoursPerDay: field ? hoursPerDay : null,
    });
    return people().find((s) => s.id === id);
  }

  /**
   * Runs inside the caller's transaction, after a property's place or a request moved from one person to another.
   * Only a move to a seasonal person is a loan. Passed on from one seasonal person to the next, it still goes back to the first owner.
   * @param {{propertyId?: number, requestId?: number, role: 'main'|'backup'|'assignee'}} what
   */
  function lend({ propertyId = null, requestId = null, role }, fromId, toId) {
    const to = repos.staff.get(toId);
    if (!to?.endsOn) return;
    const earlier = repos.loans.open().find((l) => l.propertyId === propertyId && l.requestId === requestId && l.role === role && l.staffId === fromId);
    if (earlier) repos.loans.close(earlier.id, clock.now().toISOString());
    repos.loans.insert({ propertyId, requestId, role, staffId: toId, returnsTo: earlier ? earlier.returnsTo : fromId, createdAt: clock.now().toISOString() });
  }

  /**
   * Gives back what people whose last day has passed still hold. Safe to run any number of times:
   * a returned loan is closed in the same transaction, and a place someone changed by hand is left alone.
   * @returns {number} how many places went back
   */
  function returnEnded() {
    const staff = repos.staff.list();
    const left = new Set(staff.filter(hasLeft).map((s) => s.id));
    if (!left.size) return 0;
    const name = (id) => staff.find((s) => s.id === id)?.name ?? null;
    const lead = staff.find((s) => s.role === 'lead' && !left.has(s.id));
    const at = clock.now().toISOString();
    const log = (entry) => repos.activity.insert({ actorId: null, createdAt: at, ...entry });
    let moved = 0;
    return tx(db, () => {
      const loans = repos.loans.open().filter((l) => left.has(l.staffId));
      for (const loan of loans.filter((l) => l.propertyId)) {
        repos.loans.close(loan.id, at);
        const p = repos.properties.get(loan.propertyId);
        const [key, label] = ROLE[loan.role];
        if (p[key] !== loan.staffId) continue; // moved by hand since
        const ended = `${loan.staffName}'s last day has passed`;
        const back = loan.returnsTo && !left.has(loan.returnsTo) ? loan.returnsTo : null;
        let after, reason;
        if (loan.role === 'main') {
          const main = back ?? lead.id;
          after = { mainStaffId: main, backupStaffId: p.backupStaffId === main || left.has(p.backupStaffId) ? null : p.backupStaffId };
          reason = back ? `${label}: ${ended}` : `${label}: ${ended} and ${name(loan.returnsTo) ?? 'nobody'} can't take it back, so the team lead has it until someone is chosen`;
        } else {
          after = { mainStaffId: p.mainStaffId, backupStaffId: back === p.mainStaffId ? null : back };
          reason = `${label}: ${ended}`;
        }
        repos.properties.update(p.id, after);
        log({ propertyId: p.id, type: 'people_changed', fromValue: loan.staffName, toValue: name(after[key]), reason });
        moved++;
      }
      // Their open requests go back to whoever handed them over, else to whoever now has the property, else to the queue.
      const lent = new Map(loans.filter((l) => l.requestId).map((l) => [l.requestId, l]));
      for (const loan of lent.values()) repos.loans.close(loan.id, at);
      for (const r of repos.requests.list('open').filter((x) => left.has(x.assigneeId))) {
        const loan = lent.get(r.id);
        const main = r.propertyId ? repos.properties.get(r.propertyId).mainStaffId : null;
        const to = [loan?.staffId === r.assigneeId ? loan.returnsTo : null, main].find((x) => x && !left.has(x)) ?? null;
        repos.requests.update(r.id, { assigneeId: to });
        log({ requestId: r.id, type: 'assigned', fromValue: name(r.assigneeId), toValue: name(to), reason: `${name(r.assigneeId)}'s last day has passed` });
        moved++;
      }
      return moved;
    });
  }

  /** Who leaves next, and where each of their places goes back. */
  function ending() {
    const loans = repos.loans.open();
    return repos.staff.list().filter((s) => s.endsOn && !hasLeft(s)).sort((a, b) => a.endsOn.localeCompare(b.endsOn)).map((s) => ({
      id: s.id, name: s.name, endsOn: s.endsOn,
      returns: loans.filter((l) => l.staffId === s.id && l.propertyId).map((l) => ({ ref: l.ref, role: ROLE[l.role][1], to: l.returnsToName ?? (l.role === 'main' ? 'the team lead' : 'nobody') })),
      requests: loans.filter((l) => l.staffId === s.id && l.requestId).length,
    }));
  }

  return { active, setLastDay, lend, returnEnded, ending, team, add };
}
