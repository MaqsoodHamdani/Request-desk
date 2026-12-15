/**
 * Who may take work or a property away from someone: nobody has it yet, it is their own, or they lead the team.
 * @param {{id: number, role: string}} actor
 * @param {number|null} personId who has it now
 */
export const mayMove = (actor, personId) => !personId || personId === actor.id || actor.role === 'lead';
