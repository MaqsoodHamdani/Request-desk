// Fictional seed data, written to make the demo work. Every timestamp is
// relative to the moment of seeding, so waiting times, overdue flags and the
// 30-day repeat window are right whenever the app is started or reset.
// The seeded queue has no Emergency, so the simulated gas message lands alone on top.
//
// Run directly (npm run reset) to delete the database file and re-seed it.
import { rmSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { openDb, tx } from './connection.js';
import { makeRepos } from './repos.js';
import { makeTriage } from '../services/triage.js';
import { makeIntake } from '../services/intake.js';
import { makeAway } from '../services/away.js';
import { makeAlerts } from '../services/alerts.js';
import { noneLlm } from '../providers/llm/none.js';
import { CATEGORIES, categorise } from '../domain/categories.js';
import { TYPES, euros, ruleText } from '../domain/decisions.js';
import { score } from '../domain/scoring.js';
import { shortSummary } from '../domain/text.js';
import { dayStart, finishDueAt, localDate } from '../domain/targets.js';
import { nextDay } from '../domain/plan.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// ---------- Staff ----------
const STAFF = [
  { name: 'Ana Costa', email: 'ana@desk.test', role: 'coordinator' },
  { name: 'Javier Ruiz', email: 'javier@desk.test', role: 'coordinator' },
  { name: 'Carmen López', email: 'carmen@desk.test', role: 'lead' },
  { name: 'Rui Santos', email: 'rui@desk.test', role: 'coordinator' }, // seasonal: last day set below
];
const ANA = 1, JAVIER = 2, CARMEN = 3, RUI = 4;

// The field team works in Lisbon only; elsewhere the firm sends vendors. Marco works the busy weeks, like Rui.
const FIELD = [
  { name: 'Nuno Pires', email: 'nuno@field.test', skill: 'maintenance', homeZone: 'lis-centre', hoursPerDay: 8 },
  { name: 'Marco Dias', email: 'marco@field.test', skill: 'maintenance', homeZone: 'lis-east', hoursPerDay: 8, seasonal: true },
  { name: 'Inês Rocha', email: 'ines@field.test', skill: 'cleaning', homeZone: 'lis-west', hoursPerDay: 7 },
  { name: 'Paula Gomes', email: 'paula@field.test', skill: 'cleaning', homeZone: 'lis-centre', hoursPerDay: 6 },
];
const NUNO = 5, MARCO = 6, INES = 7, PAULA = 8;
// Minutes on site that past jobs of each kind took, before a little variation.
const TOOK = { water_leak: 75, heating: 90, electrical: 45, drains: 60, locks: 30, appliances: 60, windows_walls: 60, pests: 45, general: 45 };
const LIS_ZONES = {
  'Rua da Prata': 'lis-centre', 'Rua dos Fanqueiros': 'lis-centre',
  'Rua de São Bento': 'lis-west', 'Calçada do Combro': 'lis-west', 'Rua Ferreira Borges': 'lis-west',
  'Av. Almirante Reis': 'lis-east', 'Rua Morais Soares': 'lis-east', 'Rua da Graça': 'lis-east', 'Av. de Roma': 'lis-north',
};
// Holiday lets: commercially the most important, and cleaned between guests.
const KEY = ['LIS-016', 'LIS-024', 'LIS-038', 'LIS-047'];

// ---------- Properties: 30 in Portugal, 20 in Spain ----------
const CITY = {
  LIS: { city: 'Lisboa', country: 'PT', nums: [3, 7, 9, 11, 14, 16, 19, 21, 22, 24, 27, 30, 33, 35, 38, 41, 44, 47],
    streets: ['Rua da Prata', 'Av. Almirante Reis', 'Rua de São Bento', 'Rua Morais Soares', 'Rua dos Fanqueiros', 'Calçada do Combro', 'Rua da Graça', 'Av. de Roma', 'Rua Ferreira Borges'] },
  OPO: { city: 'Porto', country: 'PT', nums: [2, 5, 8, 12, 15, 19, 22, 24, 27, 29, 31, 34],
    streets: ['Rua de Cedofeita', 'Rua do Almada', 'Rua de Santa Catarina', 'Rua das Flores', 'Rua de Camões', 'Rua do Bonjardim'] },
  MAD: { city: 'Madrid', country: 'ES', nums: [2, 4, 7, 10, 11, 13, 16, 19, 21, 24, 26, 29],
    streets: ['Calle de Alcalá', 'Calle de Toledo', 'Calle de Embajadores', 'Calle de Atocha', 'Calle de Bravo Murillo', 'Calle de Fuencarral'] },
  VAL: { city: 'Valencia', country: 'ES', nums: [1, 3, 4, 6, 8, 9, 11, 13],
    streets: ['Carrer de Sueca', 'Av. del Puerto', 'Carrer de Cuba', 'Gran Via de Ramón y Cajal'] },
};

// Addresses the design mockups show.
const FIXED_ADDRESS = {
  'LIS-014': 'Rua da Prata 88, 3º Esq', 'LIS-022': 'Rua de São Bento 141, 2º Dto', 'LIS-007': 'Av. Almirante Reis 210, 4º Esq',
  'LIS-030': 'Rua Morais Soares 15, R/C', 'MAD-019': 'Calle de Toledo 54, 2º B', 'OPO-031': 'Rua de Cedofeita 412, 1º',
  'VAL-004': 'Carrer de Sueca 18, 3ª', 'OPO-012': 'Rua do Almada 77, 2º', 'MAD-007': 'Calle de Alcalá 233, 5º A',
  'MAD-002': 'Calle de Embajadores 90, 1º C', 'VAL-011': 'Av. del Puerto 302, 6ª', 'OPO-019': 'Rua de Santa Catarina 501, 3º',
};

const PINNED = {
  PT: {
    access: ['Key safe by the door, code with the office.', 'Concierge holds a spare key, 08:00–19:00.', 'Tenant usually home after 18:00; call first.', 'Spare keys in the office key cabinet, hook {n}.'],
    shutoff: ['Water stopcock under the kitchen sink. Fuse board behind the front door.', 'Water meter in the stairwell cupboard, ground floor. Gas valve next to the hob.', 'Main water valve in the bathroom, behind the panel. Power board in the hall.'],
    heating: ['Gas boiler (Vulcano) in the kitchen; also heats water.', 'Electric radiators; hot water from an electric cylinder in the bathroom.', 'Heat pump with indoor unit in the living room; cylinder on the balcony.'],
  },
  ES: {
    access: ['Portero automático; el conserje tiene llave (09:00–14:00).', 'Key safe at the street door, code with the office.', 'Tenant works from home most days; ring ahead.', 'Spare keys in the office key cabinet, hook {n}.'],
    shutoff: ['Llave de paso en la cocina, bajo el fregadero. Cuadro eléctrico en la entrada.', 'Water valve in the laundry cupboard. Fuse board by the front door.', 'Main water valve in the bathroom cabinet. Gas valve behind the boiler.'],
    heating: ['Caldera de gas (Junkers) en la galería; calefacción y agua caliente.', 'Calefacción central del edificio; agua caliente por termo eléctrico.', 'Aerotermia; unidad interior en el pasillo.'],
  },
};

const LIS014_HEATING = 'Vaillant combi boiler in the kitchen cupboard, left of the window. Reset button bottom left; pressure should read 1–1.5 bar. Radiator valve in the living room is stiff, turn gently.';

// Who looks after what. Ana has Portugal and Javier has Spain, except these, which are Carmen's.
const CARMENS = ['LIS-022', 'LIS-044', 'OPO-024', 'MAD-002', 'MAD-021', 'VAL-006'];
// Nobody covers these when the main person is away.
const NO_BACKUP = ['LIS-003', 'LIS-009', 'LIS-022', 'LIS-035', 'OPO-005', 'OPO-019', 'OPO-029', 'MAD-011', 'MAD-024', 'VAL-009'];

function peopleFor(ref, country, i) {
  const main = CARMENS.includes(ref) ? CARMEN : country === 'PT' ? ANA : JAVIER;
  if (NO_BACKUP.includes(ref)) return { mainStaffId: main, backupStaffId: null };
  if (ref === 'LIS-014') return { mainStaffId: ANA, backupStaffId: JAVIER };
  const others = [ANA, JAVIER, CARMEN].filter((id) => id !== main);
  return { mainStaffId: main, backupStaffId: others[i % 2] };
}

function buildProperties() {
  const out = [];
  let i = 0;
  for (const [prefix, c] of Object.entries(CITY)) {
    c.nums.forEach((n, k) => {
      const ref = `${prefix}-${String(n).padStart(3, '0')}`;
      const p = PINNED[c.country];
      const address = FIXED_ADDRESS[ref] ?? `${c.streets[k % c.streets.length]} ${12 + ((n * 37) % 380)}, ${1 + (n % 5)}º`;
      const prop = {
        ref, address, city: c.city, country: c.country,
        accessInfo: p.access[i % p.access.length].replace('{n}', String(i + 1)),
        shutoffInfo: p.shutoff[i % p.shutoff.length],
        heatingInfo: ref === 'LIS-014' ? LIS014_HEATING : p.heating[i % p.heating.length],
        ...peopleFor(ref, c.country, i),
        zone: prefix === 'LIS' ? Object.entries(LIS_ZONES).find(([street]) => address.startsWith(street))[1] : null,
        importance: KEY.includes(ref) ? 'key' : 'standard',
      };
      // 15 properties have at least one pinned field still empty ("Not recorded yet").
      if ([2, 5, 8].includes(i % 10) && ref !== 'LIS-014') {
        if (i % 3 === 0) prop.accessInfo = null;
        else if (i % 3 === 1) prop.shutoffInfo = null;
        else { prop.heatingInfo = null; prop.shutoffInfo = null; }
      }
      out.push(prop);
      i++;
    });
  }
  return out;
}

// ---------- Tenants ----------
// Named tenants: the ones the demo and the sample messages depend on.
const NAMED_TENANTS = [
  { ref: 'LIS-014', fullName: 'Marta Silva', phone: '+351912345678', language: 'pt', priorityFlag: 1, priorityReason: 'Infant at home' },
  { ref: 'LIS-022', fullName: 'Inês Moreira', phone: '+351913482207', language: 'pt' },
  { ref: 'LIS-019', fullName: 'Tom Hughes', phone: '+351916220419', email: 'tom.hughes@example.com', language: 'en' },
  { ref: 'LIS-041', fullName: 'Sam Okafor', phone: '+351918004112', email: 'sam.okafor@example.com', language: 'en' },
  { ref: 'LIS-007', fullName: 'Tiago Ramos', phone: '+351914770031', language: 'pt' },
  { ref: 'LIS-030', fullName: 'Hugo Almeida', phone: '+351917301556', language: 'pt' },
  { ref: 'LIS-033', fullName: 'João Ferreira', phone: '+351912903318', email: 'joao.ferreira@example.com', language: 'pt' },
  { ref: 'LIS-011', fullName: 'Joana Matos', phone: '+351915118842', language: 'pt' },
  { ref: 'OPO-005', fullName: 'Margarida Sousa', phone: '+351936005521', language: 'pt', priorityFlag: 1, priorityReason: 'Elderly tenant' },
  { ref: 'OPO-027', fullName: 'Rita Cardoso', phone: '+351934270990', language: 'pt' },
  { ref: 'OPO-031', fullName: 'Rui Teixeira', phone: '+351937311204', email: 'rui.teixeira@example.com', language: 'pt' },
  { ref: 'OPO-012', fullName: 'Sofia Pinto', phone: '+351932120766', language: 'pt' },
  { ref: 'OPO-019', fullName: 'Beatriz Lopes', phone: '+351938190455', language: 'pt' },
  { ref: 'MAD-019', fullName: 'Lucía Fernández', phone: '+34611190543', email: 'lucia.fernandez@example.com', language: 'es', priorityFlag: 1, priorityReason: 'Elderly tenant' },
  { ref: 'MAD-011', fullName: 'Diego Herrera', phone: '+34611110298', email: 'diego.herrera@example.com', language: 'es' },
  { ref: 'MAD-007', fullName: 'Pablo Martín', phone: '+34611070815', email: 'pablo.martin@example.com', language: 'es' },
  { ref: 'MAD-002', fullName: 'Elena Gómez', phone: '+34611020377', email: 'elena.gomez@example.com', language: 'es' },
  { ref: 'MAD-024', fullName: 'Laura Sánchez', phone: '+34611240961', language: 'es' },
  { ref: 'VAL-008', fullName: 'Carlos Vidal', phone: '+34655080412', language: 'es' },
  { ref: 'VAL-004', fullName: 'Andrea Navarro', phone: '+34655040733', language: 'es' },
  { ref: 'VAL-011', fullName: 'Marc Soler', phone: '+34655110284', language: 'es' },
  { ref: 'VAL-013', fullName: 'Nuria Castell', phone: '+34655130650', language: 'es', priorityFlag: 1, priorityReason: 'Young children at home' },
];

const PT_FIRST = ['Ana', 'Bruno', 'Carla', 'Daniel', 'Filipa', 'Gonçalo', 'Helena', 'Igor', 'Leonor', 'Miguel', 'Patrícia', 'Ricardo', 'Sara', 'Vasco', 'Catarina', 'Duarte'];
const PT_LAST = ['Rodrigues', 'Gonçalves', 'Martins', 'Oliveira', 'Pereira', 'Fernandes', 'Costa', 'Carvalho', 'Ribeiro', 'Nunes', 'Correia', 'Mendes'];
const ES_FIRST = ['Alba', 'Sergio', 'Claudia', 'Iván', 'Marina', 'Óscar', 'Paula', 'Raúl', 'Sonia', 'Hugo', 'Irene', 'Jorge'];
const ES_LAST = ['García', 'Romero', 'Torres', 'Ruiz', 'Díaz', 'Moreno', 'Jiménez', 'Álvarez', 'Molina', 'Ortega'];
const EN_NAMES = ['Emily Carter', 'James Whitfield', 'Priya Nair', 'Lukas Weber', 'Chloe Martin'];

function buildTenants(propIdByRef, props) {
  const out = NAMED_TENANTS.map(({ ref, ...t }) => ({ propertyId: propIdByRef[ref], email: null, priorityFlag: 0, priorityReason: null, ...t }));
  const covered = new Set(NAMED_TENANTS.map((t) => t.ref));
  let n = 0;
  // One tenant for every other property, plus a second tenant at 10 properties (about 60 in all).
  const slots = [...props.filter((p) => !covered.has(p.ref)), ...props.filter((_, i) => i % 5 === 1)];
  for (const p of slots) {
    const pt = p.country === 'PT';
    const en = n % 9 === 4;
    const fullName = en ? EN_NAMES[n % EN_NAMES.length]
      : pt ? `${PT_FIRST[n % PT_FIRST.length]} ${PT_LAST[(n * 7) % PT_LAST.length]}`
        : `${ES_FIRST[n % ES_FIRST.length]} ${ES_LAST[(n * 3) % ES_LAST.length]}`;
    const digits = String(400000 + n * 1373).slice(0, 6);
    out.push({
      propertyId: propIdByRef[p.ref], fullName,
      phone: pt ? `+351919${digits}` : `+34622${String(n).padStart(2, '0')}${digits.slice(0, 5)}`,
      email: n % 3 === 0 ? `${fullName.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, '.')}@example.com` : null,
      language: en ? 'en' : pt ? 'pt' : 'es', priorityFlag: 0, priorityReason: null,
    });
    n++;
  }
  return out;
}

// ---------- Contractors: one per main trade in each country ----------
const CONTRACTORS = [
  { name: 'Fixa Lda', trade: 'heating', phone: '+351213400100', email: 'obras@fixa.example.com', cities: 'Lisboa' },
  { name: 'Canalizações Tejo', trade: 'water_leak', phone: '+351213400200', email: 'geral@tejo.example.com', cities: 'Lisboa, Porto' },
  { name: 'Eletro Norte', trade: 'electrical', phone: '+351223400300', email: 'servico@eletronorte.example.com', cities: 'Porto, Lisboa' },
  { name: 'Chaves Já', trade: 'locks', phone: '+351213400400', email: 'chavesja@example.com', cities: 'Lisboa, Porto' },
  { name: 'Domésticos Silva', trade: 'appliances', phone: '+351223400500', email: 'reparacoes@dsilva.example.com', cities: 'Porto, Lisboa' },
  { name: 'Faz-Tudo Lda', trade: 'general', phone: '+351213400600', email: 'faztudo@example.com', cities: 'Lisboa, Porto' },
  { name: 'Calor Madrid SL', trade: 'heating', phone: '+34914000100', email: 'avisos@calormadrid.example.com', cities: 'Madrid' },
  { name: 'Fontanería Turia', trade: 'water_leak', phone: '+34963000200', email: 'turia@example.com', cities: 'Valencia, Madrid' },
  { name: 'Electro Levante', trade: 'electrical', phone: '+34963000300', email: 'levante@example.com', cities: 'Valencia, Madrid' },
  { name: 'Cerrajería Sol', trade: 'locks', phone: '+34914000400', email: 'cerrajeriasol@example.com', cities: 'Madrid, Valencia' },
  { name: 'Reparaciones Hogar', trade: 'appliances', phone: '+34914000500', email: 'hogar@example.com', cities: 'Madrid, Valencia' },
  { name: 'Manitas Valencia', trade: 'general', phone: '+34963000600', email: 'manitas@example.com', cities: 'Valencia, Madrid' },
];

// ---------- Closed history (about 70): category, message, what was done, what is worth knowing next time ----------
const HISTORY = [
  ['heating', 'Boiler not firing, no hot water this morning', 'Reset boiler and replaced the ignition electrode.', 'The boiler electrode wears out about once a year. Have one ready before winter.'],
  ['water_leak', 'Water dripping from the bathroom ceiling light', 'Resealed the bath upstairs; ceiling dried, no damage to wiring.'],
  ['electrical', 'Kitchen sockets keep tripping', 'Faulty kettle lead was tripping the RCD. Advised tenant; board tested OK.'],
  ['locks', 'Front door key snapped in the lock', 'Extracted key, replaced cylinder, three new keys (one in office).'],
  ['appliances', 'Fridge not cooling', 'Replaced thermostat. Fridge is 9 years old; plan replacement.', 'The fridge is 9 years old. Replace it next time instead of repairing it.'],
  ['drains', 'Kitchen sink draining slowly', 'Cleared grease trap and U-bend.'],
  ['windows_walls', 'Mould behind the bedroom wardrobe', 'Treated wall, advised tenant to keep wardrobe 5 cm off the wall.', 'The bedroom wall gets mould every winter. Check it on each visit.'],
  ['pests', 'Ants in the kitchen', 'Bait stations placed; follow-up visit not needed.'],
  ['general', 'Smoke alarm battery replacement', 'Replaced battery and tested.'],
  ['common_areas', 'Intercom not ringing in the flat', 'Building administrator replaced the handset.'],
];

const SEED_NOTES = [
  ['LIS-014', 'Marta prefers WhatsApp; she is home most mornings with the baby.', ANA, 40],
  ['LIS-022', 'Gas meter is in the shared hallway cupboard; building administrator has the key.', CARMEN, 90],
  ['OPO-031', 'Boiler is a Junkers Cerapur, installed 2015. Error F28 usually means no gas supply.', ANA, 120],
  ['MAD-007', 'Spare room radiator has an air lock every winter; bleed it first.', JAVIER, 60],
  ['MAD-019', 'Lucía has limited mobility on stairs; vendors should allow time at the door.', JAVIER, 75],
  ['VAL-004', 'Street door lock is the building\'s; only the flat door is ours.', JAVIER, 150],
  ['LIS-007', 'Kitchen units are new (2025). Plumber must not drill the worktop.', ANA, 55],
  ['LIS-030', 'Shower tray drain is shallow; a plunger usually fixes it.', ANA, 200],
  ['OPO-012', 'Tenant works nights; visits after 13:00 only.', ANA, 33],
  ['MAD-002', 'Old timber windows, listed building: replacement needs council approval.', CARMEN, 240],
  ['VAL-011', 'Washing machine is the tenant\'s own, not ours. Check before sending a vendor.', JAVIER, 18],
  ['OPO-019', 'Noise complaints about flat 4º go to the building administrator first.', ANA, 45],
  ['LIS-019', 'Bathroom is directly under the roof terrace; check the terrace drain after heavy rain.', CARMEN, 130],
  ['LIS-041', 'Sam is often travelling; email works better than phone.', ANA, 28],
];

// Property or vendor, what differs from normal billing, who wrote it, days ago.
const INVOICING_NOTES = [
  ['LIS-014', 'Owner approves any work over €200 before it starts.', ANA, 110],
  ['MAD-011', 'Owner wants to be told before any job over €300.', JAVIER, 95],
  ['OPO-031', 'Send boiler invoices to the owner, not to us.', ANA, 84],
  ['LIS-022', 'The building pays for anything on the shared gas pipe. Bill the administrator.', CARMEN, 88],
  ['VAL-004', 'The tenant pays for lost keys, as agreed in the contract.', JAVIER, 140],
  ['Calor Madrid SL', 'Call-out fee €45, charged even when nothing needs repair.', JAVIER, 80],
  ['Fixa Lda', 'Sends one invoice a month. Ask for a separate one when the owner pays.', CARMEN, 100],
  ['Canalizações Tejo', 'Weekend visits cost double. Check with a lead first.', ANA, 61],
];

// ---------- Rules and past decisions ----------
// Days ago, all by Carmen. Until 31 days ago almost everything went to her; these rules changed that.
const RULES = {
  small: [31, { type: 'spending', upToCents: 20000, action: 'approve' }],
  owner: [31, { type: 'spending', ref: 'LIS-014', overCents: 20000, upToCents: 100000, action: 'owner' }],
  // Staff approve more on their own at Peak. A placeholder, to be tuned with the firm.
  peak: [1, { type: 'spending', upToCents: 40000, action: 'approve', mode: 'peak' }],
  // In plain words, for AI. Newer than every sample answer, so none of those was given by them.
  paint: [1, { body: 'Tenants may paint the walls if they use white, and we check it before they leave', action: 'approve' }],
  guarantee: [1, { body: 'We don\'t pay a vendor to come back when their own repair fails within six months', action: 'tell' }],
  keys: [1, { body: 'A tenant who loses keys or an entry card pays for the new ones', action: 'tell' }],
  instalments: [1, { body: 'One month\'s rent may be paid in two parts if the tenant always paid on time', action: 'approve' }],
};

// [property, category, message, what was done, days ago, asked by, type, cost in euros, question, rule, answer, answered by, reason]
// No answer: the rule approved it. In the last 30 days, none shares a property and category with an open request
// or a sample message, so the ranking of those stays the same.
const DECIDED = [
  ['OPO-008', 'windows_walls', 'I would like to paint the bedroom before I move out', 'Agreed in writing. Walls checked after painting.', 55, ANA, 'exception', null,
    'The tenant wants to paint the bedroom before moving out. Do we allow it?', null, 'approved', CARMEN, 'Yes, in white only, and we check it before they leave.'],
  ['LIS-021', 'heating', 'Boiler stops after a few minutes', 'Cleaned the burner and asked for a quote for a new boiler.', 52, ANA, 'spending', 720,
    'The control board is broken. Replace it?', null, 'declined', CARMEN, 'The boiler is 14 years old. Get a quote for a new one first.'],
  ['OPO-015', 'noise', 'The neighbour upstairs moves furniture at night', 'Same letter sent to both tenants. Quiet since then.', 50, JAVIER, 'tenant_dispute', null,
    'Tenants on two floors blame each other for the noise. Send both a written warning?', null, 'approved', CARMEN, 'Yes. Send both the same letter, with the quiet hours.'],
  ['MAD-013', 'water_leak', 'Dripping pipe behind the washing machine', 'Replaced the pipe joint.', 48, JAVIER, 'spending', 180,
    'Replace the pipe joint behind the washing machine?', null, 'approved', CARMEN, 'Small amount, go ahead.'],
  ['OPO-022', 'heating', 'The radiators are only warm near the boiler', 'New circulation pump fitted.', 44, ANA, 'spending', 550,
    'Replace the circulation pump instead of repairing it again?', null, 'approved', CARMEN, 'Third repair this year. A new pump costs less than a fourth visit.'],
  ['LIS-027', 'appliances', 'The oven does not get hot', 'Replaced the heating element.', 41, ANA, 'spending', 140,
    'Replace the heating element of the oven?', null, 'approved', CARMEN, 'Fine. You should not need me for amounts like this.'],
  ['VAL-001', 'locks', 'The key turns but the door stays locked', 'Lock repaired on the second visit. One visit paid.', 38, JAVIER, 'vendor_conflict', null,
    'Cerrajería Sol billed two visits for one lock. Do we pay both?', null, 'declined', CARMEN, 'Pay one. The second visit was to fix their own mistake.'],
  ['VAL-008', 'noise', 'A party until 3 in the morning, again', 'Called the tenant, who apologised to the neighbours.', 36, ANA, 'tenant_dispute', null,
    'A neighbour wants us to end the tenant\'s contract because of a party. Do we?', null, 'declined', CARMEN, 'One party is not enough. Call the tenant first.'],
  ['MAD-026', 'billing', 'I need more time to pay this month', 'Rent paid in two parts, both on time.', 35, JAVIER, 'exception', null,
    'The tenant changed jobs. May they pay this month\'s rent in two parts?', null, 'approved', CARMEN, 'Yes, this month only. They have paid on time for four years.'],
  ['OPO-002', 'locks', 'One of my keys broke', 'New cylinder and three keys.', 27, ANA, 'spending', 95, 'Replace the cylinder of the front door?', 'small'],
  ['LIS-035', 'drains', 'The shower drain smells', 'Cleaned the drain and replaced the trap.', 24, ANA, 'spending', 80, 'Replace the trap under the shower?', 'small'],
  ['OPO-029', 'appliances', 'The washing machine leaks', 'New washing machine delivered.', 22, JAVIER, 'spending', 320,
    'The repair costs €210 and the machine is 11 years old. Buy a new one?', null, 'approved', CARMEN, 'Yes. The repair would not last a year.'],
  ['VAL-009', 'electrical', 'Two sockets in the kitchen are dead', 'Replaced both sockets and the fuse.', 21, JAVIER, 'spending', 130, 'Replace two sockets and the fuse?', 'small'],
  ['LIS-047', 'heating', 'The boiler loses pressure every day', 'New expansion vessel and valve.', 19, ANA, 'spending', 640,
    'Replace the expansion vessel and the safety valve?', null, 'approved', CARMEN, 'Yes. The boiler is only 5 years old, so it is worth it.'],
  ['OPO-034', 'appliances', 'The fridge light and fan stopped', 'New fan fitted.', 18, ANA, 'spending', 160, 'Replace the fan of the fridge?', 'small'],
  ['LIS-009', 'noise', 'The dog next door barks all day', 'The neighbour agreed to keep the dog inside.', 16, ANA, 'tenant_dispute', null,
    'The tenant asks for a lower rent because of a barking dog next door. Do we agree?', null, 'declined', CARMEN, 'It is not our dog. Talk to the neighbour before anything else.'],
  ['MAD-013', 'pests', 'Ants in the bathroom', 'Treated, with a second visit after a week.', 14, JAVIER, 'spending', 110, 'Pay for two visits against ants?', 'small'],
  ['VAL-013', 'water_leak', 'Water under the dishwasher', 'Replaced the pipe and the damaged panel.', 11, JAVIER, 'spending', 410,
    'Replace the pipe and the damaged cupboard panel?', null, 'approved', CARMEN, 'Yes, do both in one visit.'],
  ['LIS-047', 'water_leak', 'The kitchen tap drips', 'New tap fitted.', 9, ANA, 'spending', 185, 'Replace the kitchen tap?', 'small'],
  ['OPO-008', 'windows_walls', 'The window still lets water in', 'The vendor came back and sealed the frame, free of charge.', 8, ANA, 'vendor_conflict', null,
    'The vendor wants a new call-out fee to come back to the same window. Do we pay it?', null, 'declined', CARMEN, 'No. Their repair has a six-month guarantee.'],
  ['MAD-026', 'billing', 'I want to leave one month early', 'Contract ended early. New tenant found.', 6, JAVIER, 'exception', null,
    'The tenant wants to end the contract a month early without the fee. Do we allow it?', null, 'approved', CARMEN, 'Yes. A new tenant can start on the 1st.'],
  ['LIS-009', 'locks', 'The mailbox key is lost', 'New mailbox lock and two keys.', 5, ANA, 'spending', 70, 'Replace the mailbox lock?', 'small'],
];

// Still waiting: [message of the open request, vendor on it, asked by, hours ago, type, cost in euros, question, rule]
const WAITING = [
  ['Two radiators are cold and the boiler makes a loud noise', 'Faz-Tudo Lda', ANA, 2, 'spending', 600, 'The heat exchanger is blocked. Replace it?', null],
  ['Front door lock is stiff, key hard to turn. Tenant can still get in.', 'Cerrajería Sol', JAVIER, 30, 'vendor_conflict', null,
    'Cerrajería Sol missed the visit and now wants to bill it. Do we pay?', null],
  ['Bathroom extractor fan stopped working and makes a buzzing sound', null, ANA, 3, 'spending', 240, 'The fan can\'t be repaired. Replace it?', null],
];

/** Writes a decision as if it was asked `askedMs` ago, with its log. */
function addDecision(repos, now, ruleIds, requestId, { by, type, euros: cost, question, rule, answer, answeredBy, reason, askedMs, answerMs }) {
  const r = repos.requests.get(requestId);
  const at = (ms) => new Date(now - ms).toISOString();
  const costCents = cost && cost * 100;
  const title = `${TYPES[type].label}${cost ? `, ${euros(costCents)}` : ''}`;
  const byRule = rule === 'small';
  const answeredAs = byRule ? 'rule' : 'lead';
  repos.decisions.insert({
    requestId, type, question, costCents, ruleId: rule ? ruleIds[rule].id : null, askedBy: by, askedAt: at(askedMs),
    facts: {
      property: r.propertyRef, city: r.propertyCity, country: r.propertyCountry, category: r.category, priority: r.level, request: r.summary,
      tenantPriority: r.tenantFlagged ? r.tenantFlagReason : null, vendor: r.contractorName, approvedCents: 0, declinedBefore: false,
      invoicing: repos.notes.forProperty(r.propertyId).filter((n) => n.invoicing).map((n) => n.body),
    },
    ...(byRule || answer ? { status: byRule ? 'approved' : answer, answeredAs, answeredBy: byRule ? null : answeredBy, answeredAt: at(byRule ? askedMs : answerMs), reason: byRule ? null : reason } : {}),
  });
  repos.activity.insert({ requestId, actorId: by, type: 'decision_asked', toValue: title, reason: question, createdAt: at(askedMs) });
  if (byRule) repos.activity.insert({ requestId, actorId: null, type: 'decision_answered', fromValue: title, toValue: 'approved', reason: `Rule: ${ruleIds[rule].text}`, createdAt: at(askedMs) });
  else if (answer) repos.activity.insert({ requestId, actorId: answeredBy, type: 'decision_answered', fromValue: title, toValue: answer, reason, createdAt: at(answerMs) });
}

function seedBase(db, repos, now) {
  const at = (ms) => new Date(now - ms).toISOString();

  for (const s of STAFF) repos.staff.insert(s);

  const props = buildProperties();
  const propIdByRef = {};
  for (const p of props) propIdByRef[p.ref] = repos.properties.insert(p);

  const tenants = buildTenants(propIdByRef, props);
  const tenantIdByName = {};
  for (const t of tenants) tenantIdByName[t.fullName] = repos.tenants.insert(t);

  const contractorId = {};
  for (const c of CONTRACTORS) contractorId[c.name] = repos.contractors.insert(c);
  // The right trade in that city, or else the general handyman there.
  const contractorFor = (trade, city) => {
    const pool = CONTRACTORS.filter((c) => c.cities.includes(city));
    const c = pool.find((x) => x.trade === trade) ?? pool.find((x) => x.trade === 'general');
    return contractorId[c.name];
  };
  const tenantAt = (ref) => tenants.findIndex((t) => t.propertyId === propIdByRef[ref]) + 1;

  const past = []; // finished Lisbon requests: the field team went, and how long it took is known
  function closed({ ref, category, text, note, daysAgo, by, nextNote = null }) {
    const prop = props.find((p) => p.ref === ref);
    const vendor = contractorFor(category, prop.city);
    if (!repos.propertyVendors.has(propIdByRef[ref], vendor)) repos.propertyVendors.attach(propIdByRef[ref], vendor);
    const s = score({ category, text });
    const receivedAt = at(daysAgo * DAY);
    const closedAt = at(daysAgo * DAY - 2 * DAY);
    const channel = daysAgo % 2 ? 'whatsapp' : 'phone';
    const id = repos.requests.insert({
      propertyId: propIdByRef[ref], tenantId: tenantAt(ref) || null, channel,
      sender: null, rawText: text, summary: shortSummary(text, 300), category, categorySource: 'rules',
      level: s.level, levelSource: 'score', baseScore: s.baseScore, reasons: s.reasons, status: 'closed',
      assigneeId: by, contractorId: vendor,
      receivedAt, respondedAt: at(daysAgo * DAY - HOUR), closedAt, resolutionNote: note,
    });
    repos.activity.insert({ requestId: id, actorId: null, type: 'created', toValue: channel, createdAt: receivedAt });
    repos.activity.insert({ requestId: id, actorId: by, type: 'closed', toValue: 'closed', reason: note, createdAt: closedAt });
    if (prop.zone) past.push({ id, ref, category, text, closedAt });
    if (nextNote) {
      repos.notes.insert({ propertyId: propIdByRef[ref], body: nextNote, authorId: by, sourceRequestId: id, createdAt: closedAt });
    }
    return id;
  }

  // The LIS-014 heating history the demo relies on: Fixa Lda, twice.
  closed({ ref: 'LIS-014', category: 'heating', text: 'Radiators lukewarm and the boiler keeps cutting out', daysAgo: 160,
    by: ANA, note: 'Bled radiators, repressurised boiler to 1.2 bar.' });
  // 23 days before the open LIS-014 request, which arrived 3 hours ago.
  closed({ ref: 'LIS-014', category: 'heating', text: 'No heating, boiler shows a flame error', daysAgo: 23 + 3 / 24,
    by: ANA, note: 'Replaced thermocouple; valve is stiff',
    nextNote: 'Living-room radiator valve is stiff and will need replacing on the next visit.' });

  // Everything else is older than 30 days, so no other open request gets a repeat bonus.
  // The main person handles the first at each property. At two thirds of them a colleague handles another,
  // so at the rest only one person knows the place. A few properties have no history at all.
  const others = props.filter((p) => p.ref !== 'LIS-014');
  for (let i = 0; i < 42; i++) {
    const { ref, mainStaffId, backupStaffId } = others[(i * 9) % others.length];
    const past = (n, by, daysAgo) => {
      const [category, text, note, nextNote] = HISTORY[n % HISTORY.length];
      closed({ ref, category, text, note, nextNote, by, daysAgo });
    };
    past(i, mainStaffId, 35 + i * 7);
    if (i % 3) past(i + 3, backupStaffId ?? (mainStaffId === CARMEN ? ANA : CARMEN), 64 + i * 7);
  }

  const ruleIds = {};
  for (const [key, [daysAgo, { ref, ...rule }]] of Object.entries(RULES)) {
    const id = repos.rules.insert({ type: null, ...rule, propertyId: propIdByRef[ref] ?? null, createdBy: CARMEN, createdAt: at(daysAgo * DAY) });
    ruleIds[key] = { id, text: ruleText({ overCents: null, upToCents: null, ...rule }, { propertyRef: ref, categoryLabel: CATEGORIES[rule.category]?.label }) };
  }
  for (const [ref, body, authorId, daysAgo] of SEED_NOTES) {
    repos.notes.insert({ propertyId: propIdByRef[ref], body, authorId, createdAt: at(daysAgo * DAY) });
  }
  for (const [about, body, authorId, daysAgo] of INVOICING_NOTES) {
    const subject = propIdByRef[about] ? { propertyId: propIdByRef[about] } : { contractorId: contractorId[about] };
    repos.notes.insert({ ...subject, invoicing: 1, body, authorId, createdAt: at(daysAgo * DAY) });
  }
  repos.notes.insert({ tenantId: tenantIdByName['Marta Silva'], body: 'Speaks English and Portuguese. Infant at home: offer the earliest slot.', authorId: ANA, createdAt: at(41 * DAY) });
  repos.notes.insert({ tenantId: tenantIdByName['Pablo Martín'], body: 'Very understanding; happy with afternoon visits.', authorId: JAVIER, createdAt: at(70 * DAY) });
  repos.notes.insert({ tenantId: tenantIdByName['Lucía Fernández'], body: 'Her son (+34 611 900 112) can let vendors in.', authorId: JAVIER, createdAt: at(52 * DAY) });
  repos.notes.insert({ contractorId: contractorId['Fixa Lda'], body: 'Reliable; usually same-day in Lisbon if called before 11:00.', authorId: CARMEN, createdAt: at(100 * DAY) });
  repos.notes.insert({ contractorId: contractorId['Calor Madrid SL'], body: 'Ask for Sergio; he knows our buildings.', authorId: JAVIER, createdAt: at(80 * DAY) });
  repos.notes.insert({ contractorId: contractorId['Chaves Já'], body: 'Keeps copies of our master cylinders; quote the property ref.', authorId: ANA, createdAt: at(65 * DAY) });

  // After the notes: each decision keeps the invoicing exceptions it was made with.
  for (const [ref, category, text, note, daysAgo, by, type, cost, question, rule, answer, answeredBy, reason] of DECIDED) {
    const requestId = closed({ ref, category, text, note, daysAgo, by });
    addDecision(repos, now, ruleIds, requestId, {
      by, type, euros: cost, question, rule, answer, answeredBy, reason, askedMs: daysAgo * DAY - 4 * HOUR, answerMs: daysAgo * DAY - (rule ? 6 : 26) * HOUR,
    });
  }

  return { propIdByRef, tenantIdByName, contractorId, ruleIds, past };
}

// ---------- The open queue (16) ----------
// [ref or null, tenant name or sender, channel, text, age in ms, status, assignee, hold reason]
const OPEN = [
  ['LIS-014', 'Marta Silva', 'whatsapp', 'No heating since last night, and we have a baby at home. The living room radiator is completely cold and the boiler shows a flame error again.', 3 * HOUR, 'new', null],
  ['MAD-019', 'Lucía Fernández', 'email', 'Our toilet is blocked and it is the only one in the flat. Please send someone today.', 1 * HOUR, 'in_progress', JAVIER],
  ['OPO-031', 'Rui Teixeira', 'email', 'No hot water since yesterday evening. The boiler shows error F28.', 5 * HOUR, 'new', null],
  ['VAL-004', 'Andrea Navarro', 'phone', 'Front door lock is stiff, key hard to turn. Tenant can still get in.', 4 * DAY, 'waiting', JAVIER, 'contractor'],
  ['OPO-012', 'Sofia Pinto', 'whatsapp', 'Bathroom extractor fan stopped working and makes a buzzing sound', 26 * HOUR, 'in_progress', ANA],
  ['LIS-007', 'Tiago Ramos', 'whatsapp', 'Water dripping under the kitchen sink, I put a bucket under it', 40 * MIN, 'new', null],
  ['MAD-007', 'Pablo Martín', 'email', 'El radiador del cuarto de invitados no calienta. No hay prisa, no usamos esa habitación.', 1 * HOUR, 'new', null],
  ['LIS-030', 'Hugo Almeida', 'phone', 'Shower drains slowly, water stands for a few minutes', 30 * HOUR, 'waiting', ANA, 'tenant'],
  ['MAD-002', 'Elena Gómez', 'email', 'Cold draught from the living-room window whenever it is windy', 10 * DAY, 'new', null],
  ['VAL-011', 'Marc Soler', 'whatsapp', "Washing machine won't spin and the door stays shut", 3 * HOUR, 'new', null],
  [null, '+34 611 204 877', 'whatsapp', 'The lift is stuck again', 25 * MIN, 'new', null],
  ['OPO-019', 'Beatriz Lopes', 'whatsapp', 'Os vizinhos fazem barulho todas as noites', 2 * HOUR, 'new', null],
  ['MAD-024', 'Laura Sánchez', 'whatsapp', 'Hay cucarachas en la cocina otra vez', 2 * DAY, 'waiting', JAVIER, 'contractor'],
  ['LIS-033', 'João Ferreira', 'email', 'Preciso da segunda via do recibo da renda de novembro', 3 * DAY, 'in_progress', ANA],
  ['LIS-011', 'Joana Matos', 'whatsapp', 'A luz da casa de banho deixou de funcionar', 5 * HOUR, 'in_progress', ANA],
  ['OPO-022', 'Lukas Weber', 'email', 'Two radiators are cold and the boiler makes a loud noise', 1 * DAY, 'in_progress', ANA],
];

/** Wipes every table and re-seeds. Safe to call on a live database (demo reset). */
export async function seed(db, now = new Date()) {
  const repos = makeRepos(db);
  const at = (ms) => new Date(now - ms).toISOString();

  const ids = tx(db, () => {
    db.exec('UPDATE requests SET duplicate_of = NULL, merged_into = NULL');
    for (const t of ['visits', 'property_uses', 'loans', 'mode_periods', 'settings', 'absences', 'outbox', 'alerts', 'activity', 'notes', 'property_vendors', 'decisions', 'rules', 'requests', 'known_senders', 'tenants', 'contractors', 'properties', 'staff']) db.exec(`DELETE FROM ${t}`);
    const base = seedBase(db, repos, now);
    // Peak starts in three weeks, so the team lead sees a planned switch. Seasonal staff stay until its last day.
    const peak = { startsOn: localDate(+now + 21 * DAY, 'PT'), endsOn: localDate(+now + 48 * DAY, 'PT') };
    repos.modePeriods.insert({ mode: 'peak', ...peak, createdBy: CARMEN, createdAt: new Date(now).toISOString() });
    repos.staff.update(RUI, { endsOn: peak.endsOn });
    for (const { seasonal, ...f } of FIELD) {
      repos.staff.insert({ ...f, role: 'field', ...(seasonal && { startsOn: localDate(+now - 45 * DAY, 'PT'), endsOn: peak.endsOn }) });
    }
    // How long past jobs took, so Assign someone starts from what each kind of job usually takes.
    for (const p of base.past) {
      const took = (TOOK[p.category] ?? 60) + [0, 15, -15, 30, 0][p.id % 5];
      const done = new Date(Date.parse(p.closedAt) - 2 * HOUR);
      repos.visits.insert({ propertyId: base.propIdByRef[p.ref], requestId: p.id, title: shortSummary(p.text, 50), skill: 'maintenance', day: localDate(done, 'PT'),
        minutes: 60, assigneeId: NUNO, assignedAt: at(+now - Date.parse(p.closedAt) + DAY), arrivedAt: new Date(+done - took * 60_000).toISOString(), finishedAt: done.toISOString(), createdAt: at(+now - Date.parse(p.closedAt) + DAY) });
    }
    return base;
  });

  const triage = makeTriage({ repos, llm: noneLlm });
  const clock = { now: () => now };
  const away = makeAway({ repos, clock });
  const intake = makeIntake({ db, repos, triage, clock, away });
  const open = {};
  for (const [ref, who, channel, text, age, status, assignee, holdReason = null] of OPEN) {
    const tenantId = ref ? ids.tenantIdByName[who] : null;
    const { requestId: id } = await intake.create({
      text, channel, tenantId, propertyId: ref ? ids.propIdByRef[ref] : null,
      sender: ref ? null : who, receivedAt: at(age),
    }, channel === 'phone' || channel === 'in_person' ? { id: assignee ?? ANA } : null);
    open[text] = id;

    if (assignee) {
      const respondedAt = at(age - Math.min(age / 4, 20 * MIN));
      repos.requests.update(id, { assigneeId: assignee, status, respondedAt, holdReason, heldAt: holdReason && respondedAt });
      repos.activity.insert({ requestId: id, actorId: assignee, type: 'assigned', toValue: STAFF[assignee - 1].name, createdAt: respondedAt });
      repos.activity.insert({ requestId: id, actorId: assignee, type: 'status_changed', fromValue: 'new', toValue: status, reason: holdReason, createdAt: respondedAt });
    }
  }

  // Today in the field: everyone nearly full, so an emergency means moving something.
  const today = localDate(now, 'PT'), tomorrow = nextDay(today);
  const visit = (ref, title, skill, minutes, extra = {}) => repos.visits.insert({
    propertyId: ids.propIdByRef[ref], title, skill, minutes, day: today, createdAt: at(2 * DAY), ...extra,
    assignedAt: extra.assigneeId ? at(2 * DAY) : null,
  });
  const fixed = (from, to) => ({ fixed: 1, windowFrom: from, windowTo: to });
  visit('LIS-022', 'Boiler service, booked with the tenant', 'maintenance', 60, { assigneeId: NUNO, ...fixed('10:00', '11:00') });
  const forRequest = (text) => ({ requestId: open[text], title: shortSummary(text, 50) });
  // Planned work with the deadline of a request: the field team is only sent to requests someone owns, and these two are
  // New and nobody's, so the work is planned on its own and keeps the day as full.
  const dueLike = (text) => { const r = repos.requests.get(open[text]); return finishDueAt(r.level, r.receivedAt, r.mode); };
  visit('LIS-014', 'Radiator valve replacement', 'maintenance', 90, { assigneeId: NUNO, dueAt: dueLike('No heating since last night, and we have a baby at home. The living room radiator is completely cold and the boiler shows a flame error again.') });
  visit('LIS-009', 'Replace a smoke alarm battery', 'maintenance', 20, { assigneeId: NUNO });
  // The tenant hands the keys back today: it can't wait.
  visit('LIS-035', 'Move-out inspection', 'maintenance', 60, { assigneeId: NUNO, dueAt: new Date(+new Date(dayStart(tomorrow, 'PT')) - 6 * HOUR).toISOString() });
  visit('LIS-027', 'Gas safety certificate, inspector booked', 'maintenance', 90, { assigneeId: MARCO, ...fixed('14:00', '15:30') });
  visit('LIS-007', 'Dishwasher hose check', 'maintenance', 60, { assigneeId: MARCO, dueAt: dueLike('Water dripping under the kitchen sink, I put a bucket under it') });
  visit('LIS-011', null, 'maintenance', 45, { assigneeId: MARCO, ...forRequest('A luz da casa de banho deixou de funcionar') });
  visit('LIS-003', 'Yearly safety inspection', 'maintenance', 90, { assigneeId: MARCO });
  visit('LIS-024', 'Inventory check before guests arrive', 'maintenance', 30, { assigneeId: MARCO });
  visit('LIS-016', 'Changeover clean', 'cleaning', 120, { assigneeId: INES, ...fixed('10:00', '13:00') });
  visit('LIS-038', 'Changeover clean', 'cleaning', 120, { assigneeId: INES, ...fixed('12:00', '16:00') });
  visit('LIS-047', 'Changeover clean', 'cleaning', 120, { assigneeId: INES, ...fixed('14:00', '18:00') });
  visit('LIS-024', 'Changeover clean', 'cleaning', 120, { assigneeId: PAULA, ...fixed('11:00', '15:00') });
  visit('LIS-014', 'Deep clean after the winter let', 'cleaning', 120, { assigneeId: PAULA });
  visit('LIS-009', 'Smoke alarm check', 'maintenance', 45, { assigneeId: NUNO, day: tomorrow });
  visit('LIS-044', 'Window seal check', 'maintenance', 60, { assigneeId: MARCO, day: tomorrow }); // nobody works in Lisbon north today
  visit('LIS-016', 'Changeover clean', 'cleaning', 120, { assigneeId: INES, day: tomorrow, ...fixed('10:00', '13:00') });

  // A staff override already in the log: the shower lowered to Low by Ana.
  const shower = open['Shower drains slowly, water stands for a few minutes'];
  repos.requests.update(shower, { level: 'low', levelSource: 'staff', levelReason: 'Tenant away until Friday', checkedBy: ANA });
  repos.activity.insert({
    requestId: shower, actorId: ANA, type: 'level_changed', fromValue: 'normal', toValue: 'low',
    reason: 'Tenant away until Friday', createdAt: at(29 * HOUR),
  });

  for (const [text, vendor, by, hours, type, cost, question, rule] of WAITING) {
    const id = open[text], vendorId = ids.contractorId[vendor];
    if (vendorId) {
      repos.requests.update(id, { contractorId: vendorId });
      const { propertyId } = repos.requests.get(id);
      if (!repos.propertyVendors.has(propertyId, vendorId)) repos.propertyVendors.attach(propertyId, vendorId);
    }
    addDecision(repos, now, ids.ruleIds, id, { by, type, euros: cost, question, rule, askedMs: hours * HOUR });
  }

  // Sample data arrives already late in places. Those alerts show in the app but are not emailed.
  makeAlerts({ db, repos, clock, away }).check({ notify: false });
}

// npm run reset
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { config } = await import('../config.js');
  for (const suffix of ['', '-wal', '-shm']) rmSync(config.dbFile + suffix, { force: true });
  const started = Date.now();
  const db = openDb(config.dbFile);
  await seed(db);
  db.close();
  console.log(`Seeded ${config.dbFile} in ${Date.now() - started} ms`);
}
