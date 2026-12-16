import { propertiesIn } from '../server/domain/places.js';
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { normalise, shortSummary } from '../server/domain/text.js';
import { detectHazard } from '../server/domain/safety-rules.js';
import { categorise } from '../server/domain/categories.js';
import { score, levelFromScore } from '../server/domain/scoring.js';
import { dueAt, limits } from '../server/domain/targets.js';
import { waitingPoints, waitingReason, sortQueue } from '../server/domain/queue.js';

describe('normalise', () => {
  test('lower-cases, strips accents and punctuation, collapses spaces', () => {
    assert.equal(normalise('  Há um CHEIRO   forte a gás! '), 'ha um cheiro forte a gas');
    assert.equal(normalise('Inundação, tubería rota'), 'inundacao tuberia rota');
  });
});

describe('safety rules', () => {
  // [message, expected hazard or null]
  const table = [
    // Gas, three languages, with and without accents
    ['There is a gas smell in the kitchen', 'gas'],
    ['I think we have a gas leak', 'gas'],
    ['It smells of gas near the boiler', 'gas'],
    ['Can smell gas on the stairs', 'gas'],
    ['Há um cheiro forte a gás na cozinha', 'gas'],
    ['Ha um cheiro a gas na sala', 'gas'],
    ['Cheira a gás no corredor', 'gas'],
    ['Acho que há uma fuga de gás', 'gas'],
    ['Huele a gas en la cocina', 'gas'],
    ['Hay olor a gas en el baño', 'gas'],
    ['Creo que hay un escape de gas', 'gas'],
    // Carbon monoxide
    ['The carbon monoxide alarm is going off', 'carbon_monoxide'],
    ['CO alarm keeps sounding', 'carbon_monoxide'],
    ['O alarme de monóxido de carbono tocou', 'carbon_monoxide'],
    ['Alarma de monóxido de carbono sonando', 'carbon_monoxide'],
    // Fire and smoke
    ['There is smoke coming from the socket', 'fire'],
    ['Small fire in the kitchen, it is out now', 'fire'],
    ['Burning smell from the fuse box', 'fire'],
    ['Há fumo a sair do quadro', 'fire'],
    ['Incêndio no prédio!', 'fire'],
    ['Cheiro a queimado na cozinha', 'fire'],
    ['Sale humo del enchufe', 'fire'],
    ['Hay olor a quemado en el salón', 'fire'],
    ['Fuego en la cocina', 'fire'],
    // Flooding
    ['The bathroom is flooding', 'flooding'],
    ['Burst pipe under the sink', 'flooding'],
    ['Water is pouring through the bathroom ceiling', 'flooding'],
    ['Inundação na casa de banho', 'flooding'],
    ['O cano rebentou na cozinha', 'flooding'],
    ['Inundación en el baño', 'flooding'],
    ['Tubería rota en la cocina', 'flooding'],
    // Electrical danger
    ['The socket is giving off sparks', 'electrical'],
    ['There are exposed wires in the hall', 'electrical'],
    ['I got an electric shock from the light switch', 'electrical'],
    ['Faíscas na tomada da sala', 'electrical'],
    ['Apanhei um choque elétrico no interruptor', 'electrical'],
    ['Salen chispas del enchufe', 'electrical'],
    ['Hay cables pelados en el pasillo', 'electrical'],
    // Lock-out and break-in
    ['I am locked out of the flat', 'lockout'],
    ['Someone tried to break-in last night', 'lockout'],
    ['Our door was forced, I think: door forced open', 'lockout'],
    ['Fiquei trancado fora de casa', 'lockout'],
    ['Houve um assalto, porta arrombada', 'lockout'],
    ['No puedo entrar en casa, la llave no gira', 'lockout'],
    ['Forzaron la puerta anoche', 'lockout'],
    // Structural
    ['Part of the ceiling collapsed in the bedroom', 'structural'],
    ['O teto caiu na sala', 'structural'],
    ['El techo se cayó en la cocina', 'structural'],
    // Clear negations: must not match
    ['There is no gas smell, just checking the boiler', null],
    ['Not gas leak related, the hob will not light', null],
    ['Sem cheiro a gás, mas o esquentador não acende', null],
    ['No hay olor a gas, solo queremos revisar la caldera', null],
    ['Sin olor a gas pero la caldera no enciende', null],
    // Unclear negations: still match (a false alarm beats a missed emergency)
    ['Not sure but I think it smells of gas', 'gas'],
    ['Not certain, maybe smoke from next door', 'fire'],
    // Things named after a danger, unless the alarm is going off
    ['Fire alarm battery keeps beeping', null],
    ['Smoke detector chirping at night', null],
    ['The fire door in the hallway squeaks', null],
    ['O detetor de fumo não tem pilha', null],
    ['El detector de humo necesita una pila', null],
    ['The fire alarm is going off', 'fire'],
    ['O alarme de incêndio está a tocar', 'fire'],
    ['There is a fire behind the fire door', 'fire'],
    // Known false alarm, accepted: it is over, but the words are there
    ['The gas smell from last week is gone', 'gas'],
    // People who are hurt or threatened
    ['My neighbour fell on the stairs and is not moving', 'person'],
    ['I want to end my life', 'person'],
    ['My ex is at the door threatening me with a knife', 'person'],
    ['A minha mãe caiu na casa de banho', 'person'],
    ['Mi vecino me amenaza con un cuchillo', 'person'],
    ['The lift is not moving', null],
    ['The curtain rail fell down, can someone come?', null],
    ['The radiator needs bleeding', null],
    // Ordinary requests: no hazard
    ['Leak under the kitchen sink', null],
    ['No heating since yesterday', null],
    ['The fireplace damper is stuck', null],
    ['Os vizinhos fazem barulho todas as noites', null],
    ['The lift is stuck again', null],
    ['No hace falta que venga nadie hoy, la caldera ya funciona', null],
    ['A pressão da água na casa de banho é fraca', null],
    ['Two tiles fell off the bathroom wall', null],
    // Word order, and danger told without the usual word
    ['Rebentou um cano e a casa está toda alagada', 'flooding'],
    ['Water is coming through the light fitting in the ceiling', 'flooding'],
    ['No electricity, smoke in the hallway', 'fire'],
    ['Strong smell of rotten eggs near the cooker', 'gas'],
    ['Ficamos com dor de cabeça quando o esquentador está ligado', 'carbon_monoxide'],
    ['O meu pai ficou preso no elevador', 'trapped'],
    ['Mi madre está atrapada en el ascensor', 'trapped'],
    ['Perdi as chaves e não consigo entrar', 'lockout'],
    ['La cerradura se ha bloqueado y no hay forma de entrar en casa', 'lockout'],
  ];

  for (const [message, expected] of table) {
    test(`${expected ?? 'none'}: ${message}`, () => {
      assert.equal(detectHazard(message)?.hazard ?? null, expected);
    });
  }

  test('reason text names the hazard', () => {
    assert.deepEqual(detectHazard('cheiro a gás'), { hazard: 'gas', reason: 'Gas smell reported' });
  });
});

describe('categories', () => {
  const cases = [
    ['Leak under the kitchen sink', 'water_leak'],
    ['No heating at the flat', 'heating'],
    ['No tenemos agua caliente desde ayer', 'heating'],
    ['Bathroom light stopped working', 'electrical'],
    ['A luz da casa de banho deixou de funcionar', 'electrical'],
    ['Slow-draining shower', 'drains'],
    ['Our toilet is blocked', 'drains'],
    ['Front door lock is stiff', 'locks'],
    ['A fechadura está presa', 'locks'],
    ['Washing machine not spinning', 'appliances'],
    ['Bedroom window will not close', 'windows_walls'],
    ['Hay cucarachas en la cocina', 'pests'],
    ['The lift is stuck again', 'common_areas'],
    ['Os vizinhos fazem barulho todas as noites', 'noise'],
    ['Question about the rent receipt', 'billing'],
  ];
  for (const [text, key] of cases) {
    test(`${key}: ${text}`, () => assert.equal(categorise(text), key));
  }

  test('unknown text is General', () => {
    assert.equal(categorise('Can someone look at the thing by the door?'), 'general');
  });

  test('highest base points win when several match', () => {
    // drains (25) and water_leak (40)
    assert.equal(categorise('The toilet is leaking'), 'water_leak');
    // noise (5) and heating (30)
    assert.equal(categorise('Radiator makes a loud noise'), 'heating');
  });

  test('a gas leak is not a water leak', () => {
    assert.equal(categorise('gas leak in the kitchen'), 'general');
  });
});

describe('scoring', () => {
  test('category alone', () => {
    const r = score({ category: 'noise', text: 'Loud music' });
    assert.equal(r.baseScore, 5);
    assert.equal(r.level, 'low');
    assert.deepEqual(r.reasons, [{ text: 'Noise and neighbours', points: 5 }]);
  });

  test('loss of service adds 25 with the matched service', () => {
    const r = score({ category: 'heating', text: 'No heating since Monday' });
    assert.equal(r.baseScore, 55);
    assert.equal(r.level, 'urgent');
    assert.deepEqual(r.reasons[1], { text: 'No heating reported', points: 25 });
  });

  test('hot water is reported as hot water, not as water', () => {
    const r = score({ category: 'heating', text: 'Sin agua caliente' });
    assert.equal(r.reasons[1].text, 'No hot water reported');
  });

  test('tenant flag adds 15 with its reason', () => {
    const r = score({ category: 'water_leak', text: 'Leak', tenantFlag: true, tenantFlagReason: 'Infant at home' });
    assert.equal(r.baseScore, 55);
    assert.equal(r.level, 'urgent');
    assert.deepEqual(r.reasons[1], { text: 'Tenant flagged: infant at home', points: 15 });
  });

  test('vulnerability words add 15', () => {
    const r = score({ category: 'windows_walls', text: 'Mould on the wall, we have a newborn' });
    assert.equal(r.baseScore, 30);
    assert.equal(r.reasons[1].text, 'Vulnerable person mentioned');
  });

  test('vulnerability counts once when both the flag and the words are present', () => {
    const r = score({ category: 'heating', text: 'Cold radiator, baby at home', tenantFlag: true, tenantFlagReason: 'Infant at home' });
    assert.equal(r.baseScore, 45);
    assert.equal(r.reasons.filter((x) => x.points === 15).length, 1);
  });

  test('repeat adds 15 with how long ago', () => {
    const r = score({ category: 'heating', text: 'Radiator cold', repeatDaysAgo: 21 });
    assert.deepEqual(r.reasons.at(-1), { text: 'Same issue at this property 21 days ago', points: 15 });
  });

  test('the demo heating request makes 85', () => {
    const r = score({ category: 'heating', text: 'No heating again', tenantFlag: true, tenantFlagReason: 'Infant at home', repeatDaysAgo: 23 });
    assert.equal(r.baseScore, 85);
    assert.equal(r.level, 'urgent');
  });

  test('the only toilet counts as loss of service', () => {
    const r = score({ category: 'drains', text: "Our toilet is blocked and it's the only one" });
    assert.equal(r.baseScore, 50);
    assert.equal(r.reasons[1].text, 'No working toilet reported');
  });

  test('a lost service is Urgent in every language, however it is said', () => {
    const level = (text) => score({ category: categorise(text), text }).level;
    for (const text of [
      'Radiators are stone cold since yesterday', 'Os radiadores estão gelados', 'Los radiadores están helados',
      'Turned on every tap and nothing comes out, the neighbours have water', 'Não sai água das torneiras', 'No sale agua de los grifos',
      "The toilet won't flush and we only have one", 'A sanita está entupida e só temos uma', 'El váter está atascado y no tenemos otro baño',
      'The whole flat has gone dark', 'Estamos sem luz desde manhã', 'Nos hemos quedado sin luz',
      'The front door does not close so anyone can walk in', 'A porta da rua não fecha', 'La puerta de entrada no cierra',
    ]) assert.equal(level(text), 'urgent', text);
    for (const text of ['The garage light is out', 'A luz do corredor está a piscar', 'The bathroom door does not close well', 'El grifo de la cocina está flojo']) {
      assert.equal(level(text), 'normal', text);
    }
  });

  test('an old age counts as a vulnerable person', () => {
    const reasons = (text) => score({ category: 'heating', text }).reasons.map((r) => r.text);
    assert.ok(reasons('La estufa se apaga y mi madre tiene 91 años').includes('Vulnerable person mentioned'));
    assert.ok(!reasons('The boiler is 9 years old').includes('Vulnerable person mentioned'));
  });

  test('"no rush" is not loss of service', () => {
    const r = score({ category: 'heating', text: "Radiator not warming up, no rush, we don't use that room" });
    assert.equal(r.baseScore, 30);
    assert.equal(r.level, 'normal');
  });

  test('level thresholds at 19, 20, 44 and 45', () => {
    assert.equal(levelFromScore(19), 'low');
    assert.equal(levelFromScore(20), 'normal');
    assert.equal(levelFromScore(44), 'normal');
    assert.equal(levelFromScore(45), 'urgent');
  });
});

describe('targets', () => {
  test('Emergency is 1 hour and Urgent 4 hours, continuous', () => {
    assert.equal(dueAt('emergency', '2026-12-12T10:00:00Z', 'PT'), '2026-12-12T11:00:00.000Z');
    assert.equal(dueAt('urgent', '2026-12-12T22:30:00Z', 'ES'), '2026-12-13T02:30:00.000Z');
  });

  test('Normal on a Friday in Lisbon is due Tuesday at the same time', () => {
    // Fri 11 Dec 2026, 15:00 Lisbon (UTC+0 in winter)
    assert.equal(dueAt('normal', '2026-12-11T15:00:00Z', 'PT'), '2026-12-15T15:00:00.000Z');
  });

  test('Normal on a Friday in Madrid uses Madrid time', () => {
    // Fri 11 Dec 2026, 23:30 UTC is already Saturday 00:30 in Madrid, so the clock starts Monday 00:00
    assert.equal(dueAt('normal', '2026-12-11T23:30:00Z', 'ES'), '2026-12-15T23:00:00.000Z');
    // The same instant is still Friday in Lisbon
    assert.equal(dueAt('normal', '2026-12-11T23:30:00Z', 'PT'), '2026-12-15T23:30:00.000Z');
  });

  test('Low on a Saturday starts Monday and is due the Monday after', () => {
    assert.equal(dueAt('low', '2026-12-12T10:00:00Z', 'PT'), '2026-12-21T00:00:00.000Z');
  });

  test('working days keep the local clock across a DST change', () => {
    // Fri 27 Mar 2026 10:00 Lisbon (UTC+0); clocks go forward Sun 29 Mar
    assert.equal(dueAt('normal', '2026-03-27T10:00:00Z', 'PT'), '2026-03-31T09:00:00.000Z');
  });

  test('which limits apply in each status', () => {
    const r = { level: 'urgent', receivedAt: '2026-12-15T06:00:00Z', status: 'new', heldAt: null, country: 'PT' };
    assert.deepEqual(limits(r), [
      { type: 'not_started', dueAt: '2026-12-15T10:00:00.000Z' },
      { type: 'not_finished', dueAt: '2026-12-18T06:00:00.000Z' },
    ]);
    assert.deepEqual(limits({ ...r, status: 'in_progress' }).map((l) => l.type), ['not_finished']);
    assert.deepEqual(limits({ ...r, status: 'waiting', heldAt: '2026-12-15T08:00:00Z' }), [
      { type: 'on_hold', dueAt: '2026-12-16T08:00:00.000Z' },
      { type: 'not_finished', dueAt: '2026-12-18T06:00:00.000Z' },
    ]);
    assert.deepEqual(limits({ ...r, status: 'closed' }), []);
  });
});

describe('queue', () => {
  const now = '2026-12-15T12:00:00Z';
  const hoursAgo = (h) => new Date(new Date(now) - h * 3600_000).toISOString();

  test('waiting points: +2 an hour, capped at 24', () => {
    assert.equal(waitingPoints(hoursAgo(0.5), now), 0);
    assert.equal(waitingPoints(hoursAgo(3), now), 6);
    assert.equal(waitingPoints(hoursAgo(12), now), 24);
    assert.equal(waitingPoints(hoursAgo(100), now), 24);
    assert.deepEqual(waitingReason(hoursAgo(3), now), { text: 'Waiting 3 h', points: 6 });
    assert.equal(waitingReason(hoursAgo(0.5), now), null);
  });

  test('among emergencies danger to life comes first, whatever the points', () => {
    const at = hoursAgo(0);
    const items = [
      { id: 'ceiling', level: 'emergency', baseScore: 90, receivedAt: at, safetyHazard: 'flooding' },
      { id: 'lowered', level: 'low', baseScore: 20, receivedAt: at, safetyHazard: 'gas' }, // staff checked: no leak
      { id: 'noise', level: 'low', baseScore: 25, receivedAt: at, safetyHazard: null },
      { id: 'gas', level: 'emergency', baseScore: 20, receivedAt: at, safetyHazard: 'gas' },
    ];
    assert.deepEqual(sortQueue(items, now).map((i) => i.id), ['gas', 'ceiling', 'noise', 'lowered']);
  });

  test('level first, then total score, then oldest first', () => {
    const items = [
      { id: 'noise', level: 'low', baseScore: 5, receivedAt: hoursAgo(2) },
      { id: 'leak', level: 'normal', baseScore: 40, receivedAt: hoursAgo(0.6) },
      { id: 'gas', level: 'emergency', baseScore: 20, receivedAt: hoursAgo(0) },
      { id: 'heat', level: 'urgent', baseScore: 50, receivedAt: hoursAgo(1) },
      { id: 'tieOld', level: 'normal', baseScore: 34, receivedAt: hoursAgo(2) },
      { id: 'tieNew', level: 'normal', baseScore: 36, receivedAt: hoursAgo(1) },
    ];
    assert.deepEqual(sortQueue(items, now).map((i) => i.id), ['gas', 'heat', 'leak', 'tieOld', 'tieNew', 'noise']);
  });

  test('waiting time never moves a request across levels', () => {
    const items = [
      { id: 'oldLow', level: 'low', baseScore: 19, receivedAt: hoursAgo(500) },
      { id: 'newNormal', level: 'normal', baseScore: 20, receivedAt: hoursAgo(0) },
    ];
    const sorted = sortQueue(items, now);
    assert.deepEqual(sorted.map((i) => i.id), ['newNormal', 'oldLow']);
    assert.equal(sorted[1].totalScore, 43);
  });
});

test('summary is cut at a word boundary', () => {
  assert.equal(shortSummary('short text'), 'short text');
  const long = 'The radiator in the spare room is not warming up at all and we would like someone to come and look at it soon';
  const s = shortSummary(long);
  assert.ok(s.length <= 91 && s.endsWith('…') && !s.includes('  '));
  assert.ok(long.startsWith(s.slice(0, -1)));
});

describe('a property named in a message', () => {
  const HOMES = [
    { ref: 'LIS-014', address: 'Rua da Prata 88, 3º Esq' }, { ref: 'LIS-015', address: 'Rua da Prata 88, 1º Dto' },
    { ref: 'LIS-140', address: 'Rua de São Bento 141, 2º Dto' }, { ref: 'VAL-011', address: 'Av. del Puerto 302, 6ª' },
  ];
  const found = (text) => propertiesIn(text, HOMES).map((p) => p.ref);
  for (const [text, refs] of [
    ['Problem at LIS-014', ['LIS-014']],
    ['it is lis14, hurry', ['LIS-014']],
    ['Estou na rua de sao bento, nº 141', ['LIS-140']],
    ['São Bento 141: no light', ['LIS-140']],
    ['141 Rua de São Bento', ['LIS-140']],
    ['Vivo en Avenida del Puerto n.º 302', ['VAL-011']],
    ['Rua da Prata 88, 3º Esq. No heating', ['LIS-014']],
    ['Rua da Prata 88, no heating', ['LIS-014', 'LIS-015']],
    ['Rua da Prata 880', []],
    ['Rua da Prata', []],
    ['The bill was 88 euros', []],
    ['The lift is stuck again', []],
    ['', []],
  ]) test(text || 'an empty message', () => assert.deepEqual(found(text), refs));
});
