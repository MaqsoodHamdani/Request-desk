// Moves one person's work to a colleague: for leave the open requests, for good the properties too.
import { tx } from '../db/connection.js';
import { mayMove } from '../domain/people.js';
import { badRequest, forbidden } from './errors.js';

export function makeHandover({ db, repos, clock, seasons }) {
  /**
   * All of it happens, or none of it.
   * @returns {{requests: number, properties: number, noBackup: number}} what moved, and how many moved properties now lack a backup
   */
  return function handover({ fromId, toId, requests, properties }, actor) {
    const from = repos.staff.get(fromId), to = repos.staff.get(toId);
    if (!from) throw badRequest('Choose whose work to hand over', 'fromId');
    if (!to || to.id === from.id) throw badRequest('Choose a colleague to take over', 'toId');
    if (!seasons.active(to)) throw badRequest(`${to.name}'s last day has passed`, 'toId');
    if (!requests && !properties) throw badRequest('Choose what to hand over');
    if (!mayMove(actor, from.id)) throw forbidden(`Only ${from.name} or a team lead can hand over ${from.name}'s work`);
    // Giving requests to someone else is assigning them, and only the lead assigns to others.
    if (requests && actor.role !== 'lead') throw forbidden('Only the team lead can hand requests to someone else');

    const log = (entry) => repos.activity.insert({ actorId: actor.id, createdAt: clock.now().toISOString(), ...entry });
    const done = { requests: 0, properties: 0, noBackup: 0 };

    tx(db, () => {
      for (const r of requests ? repos.requests.list('open').filter((x) => x.assigneeId === from.id) : []) {
        repos.requests.update(r.id, { assigneeId: to.id });
        seasons.lend({ requestId: r.id, role: 'assignee' }, from.id, to.id);
        log({ requestId: r.id, type: 'assigned', fromValue: from.name, toValue: to.name });
        done.requests++;
      }
      for (const p of properties ? repos.properties.listFull() : []) {
        const isMain = p.mainStaffId === from.id;
        if (!isMain && p.backupStaffId !== from.id) continue;
        // Someone who already had the other role there ends up as main, and the backup place is empty.
        const had = isMain ? p.backupStaffId === to.id : p.mainStaffId === to.id;
        const after = isMain
          ? { mainStaffId: to.id, backupStaffId: had ? null : p.backupStaffId }
          : { mainStaffId: p.mainStaffId, backupStaffId: had ? null : to.id };
        repos.properties.update(p.id, after);
        if (after.mainStaffId !== p.mainStaffId) seasons.lend({ propertyId: p.id, role: 'main' }, p.mainStaffId, after.mainStaffId);
        if (after.backupStaffId && after.backupStaffId !== p.backupStaffId) seasons.lend({ propertyId: p.id, role: 'backup' }, p.backupStaffId, after.backupStaffId);
        if (isMain) log({ propertyId: p.id, type: 'people_changed', fromValue: from.name, toValue: to.name, reason: 'Main person' });
        if (after.backupStaffId !== p.backupStaffId) {
          log({ propertyId: p.id, type: 'people_changed', fromValue: p.backupName, toValue: after.backupStaffId ? to.name : null, reason: 'Backup' });
        }
        done.properties++;
        if (!after.backupStaffId) done.noBackup++;
      }
    });
    return done;
  };
}
