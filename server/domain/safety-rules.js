// Step 1 of triage. A match makes the request an Emergency, and nothing
// automatic can lower it. The rules prefer a false alarm (staff can lower it
// with a reason) over a missed emergency.
import { tokens, findPhrase } from './text.js';

// Phrases are written already normalised: lower case, no accents, no punctuation.
const HAZARDS = [
  {
    hazard: 'gas',
    reason: 'Gas smell reported',
    phrases: [
      'gas smell', 'gas leak', 'leaking gas', 'smell gas', 'smell of gas', 'smells of gas',
      'smells like gas', 'smelling gas', 'strong gas smell',
      'cheiro a gas', 'cheiro forte a gas', 'cheira a gas', 'fuga de gas',
      'olor a gas', 'olor fuerte a gas', 'huele a gas', 'escape de gas',
    ],
  },
  {
    hazard: 'carbon_monoxide',
    reason: 'Carbon monoxide reported',
    phrases: ['carbon monoxide', 'co alarm', 'co detector', 'monoxido de carbono'],
  },
  {
    hazard: 'fire',
    reason: 'Fire or smoke reported',
    phrases: [
      'fire', 'smoke', 'burning smell', 'smell of burning', 'smells of burning',
      'fogo', 'fumo', 'incendio', 'cheiro a queimado',
      'fuego', 'humo', 'olor a quemado',
    ],
  },
  {
    hazard: 'flooding',
    reason: 'Flooding reported',
    phrases: [
      'flood', 'flooding', 'flooded', 'burst pipe', 'pipe burst', 'pipe has burst',
      'water pouring', 'water is pouring', 'pouring water',
      'inundacao', 'inundada', 'cano rebentou', 'cano rebentado',
      'inundacion', 'inundado', 'tuberia rota', 'se rompio una tuberia',
    ],
  },
  {
    hazard: 'electrical',
    reason: 'Electrical danger reported',
    phrases: [
      'sparks', 'sparking', 'exposed wire', 'exposed wires', 'electric shock',
      'faiscas', 'faisca', 'choque eletrico', 'choque electrico',
      'chispas', 'cables pelados', 'descarga electrica',
    ],
  },
  {
    hazard: 'lockout',
    reason: 'Lock-out or break-in reported',
    phrases: [
      'locked out', 'break in', 'broken into', 'door forced', 'burglary',
      'fiquei trancado', 'fiquei trancada', 'assalto', 'porta arrombada',
      'no puedo entrar', 'robo', 'forzaron la puerta',
    ],
  },
  {
    hazard: 'structural',
    reason: 'Structural damage reported',
    phrases: [
      'ceiling collapsed', 'ceiling fell', 'ceiling has collapsed', 'ceiling came down',
      'teto caiu', 'tecto caiu', 'techo se cayo', 'se cayo el techo',
    ],
  },
];

// A phrase is ignored only when one of these sits one or two words before it.
const NEGATIONS = new Set(['no', 'not', 'nao', 'sem', 'sin']);

const negated = (toks, i) => NEGATIONS.has(toks[i - 1]) || NEGATIONS.has(toks[i - 2]);

/** @returns {{hazard: string, reason: string} | null} */
export function detectHazard(text) {
  const toks = tokens(text);
  for (const h of HAZARDS) {
    for (const phrase of h.phrases) {
      if (findPhrase(toks, phrase).some((i) => !negated(toks, i))) {
        return { hazard: h.hazard, reason: h.reason };
      }
    }
  }
  return null;
}

export const HAZARD_KEYS = HAZARDS.map((h) => h.hazard);
