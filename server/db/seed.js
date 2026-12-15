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
import { makeAlerts } from '../services/alerts.js';
import { noneLlm } from '../providers/llm/none.js';
import { categorise } from '../domain/categories.js';
import { score } from '../domain/scoring.js';
import { shortSummary } from '../domain/text.js';

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

// ---------- Staff ----------
const STAFF = [
  { name: 'Ana Costa', role: 'coordinator' },
  { name: 'Javier Ruiz', role: 'coordinator' },
  { name: 'Carmen López', role: 'lead' },
];
const ANA = 1, JAVIER = 2, CARMEN = 3;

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
      sender: null, rawText: text, summary: shortSummary(text), category, categorySource: 'rules',
      level: s.level, levelSource: 'score', baseScore: s.baseScore, reasons: s.reasons, status: 'closed',
      assigneeId: by, contractorId: vendor,
      receivedAt, respondedAt: at(daysAgo * DAY - HOUR), closedAt, resolutionNote: note,
    });
    repos.activity.insert({ requestId: id, actorId: null, type: 'created', toValue: channel, createdAt: receivedAt });
    repos.activity.insert({ requestId: id, actorId: by, type: 'closed', toValue: 'closed', reason: note, createdAt: closedAt });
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

  return { propIdByRef, tenantIdByName };
}

// ---------- The open queue (15) ----------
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
];

/** Wipes every table and re-seeds. Safe to call on a live database (demo reset). */
export async function seed(db, now = new Date()) {
  const repos = makeRepos(db);
  const at = (ms) => new Date(now - ms).toISOString();

  const ids = tx(db, () => {
    db.exec('UPDATE requests SET duplicate_of = NULL, merged_into = NULL');
    for (const t of ['settings', 'outbox', 'alerts', 'activity', 'notes', 'property_vendors', 'requests', 'tenants', 'contractors', 'properties', 'staff']) db.exec(`DELETE FROM ${t}`);
    return seedBase(db, repos, now);
  });

  const triage = makeTriage({ repos, llm: noneLlm });
  const intake = makeIntake({ db, repos, triage, clock: { now: () => now } });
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

  // A staff override already in the log: the shower lowered to Low by Ana.
  const shower = open['Shower drains slowly, water stands for a few minutes'];
  repos.requests.update(shower, { level: 'low', levelSource: 'staff', levelReason: 'Tenant away until Friday' });
  repos.activity.insert({
    requestId: shower, actorId: ANA, type: 'level_changed', fromValue: 'normal', toValue: 'low',
    reason: 'Tenant away until Friday', createdAt: at(29 * HOUR),
  });

  // Sample data arrives already late in places. Those alerts show in the app but are not emailed.
  makeAlerts({ db, repos, clock: { now: () => now } }).check({ notify: false });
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
