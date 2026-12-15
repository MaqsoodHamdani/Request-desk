// Step 2 of triage: keyword rules pick one category. When several match, the
// one with the highest base points wins. When none match, it is General.
import { normalise, hasPhrase } from './text.js';

export const CATEGORIES = {
  water_leak: {
    label: 'Water leak', points: 40,
    words: ['leak', 'leaks', 'leaking', 'drip', 'dripping', 'water damage', 'water coming through',
      'fuga de agua', 'pinga', 'a pingar', 'infiltracao', 'gotea', 'gotera', 'goteo'],
  },
  heating: {
    label: 'Heating or hot water', points: 30,
    words: ['heating', 'heater', 'radiator', 'radiators', 'boiler', 'hot water', 'heat',
      'aquecimento', 'caldeira', 'esquentador', 'radiador', 'agua quente',
      'calefaccion', 'caldera', 'calentador', 'agua caliente', 'termo'],
  },
  electrical: {
    label: 'Electrical', points: 25,
    words: ['power', 'electricity', 'socket', 'sockets', 'outlet', 'light', 'lights', 'fuse',
      'fuses', 'breaker', 'trip switch', 'extractor fan', 'eletricidade', 'electricidade', 'luz', 'tomada',
      'disjuntor', 'quadro eletrico', 'electricidad', 'enchufe', 'enchufes', 'fusible', 'luces'],
  },
  drains: {
    label: 'Drains and toilets', points: 25,
    words: ['drain', 'drains', 'draining', 'blocked', 'clogged', 'toilet', 'toilets', 'sewage',
      'cistern', 'entupido', 'entupida', 'sanita', 'autoclismo', 'esgoto', 'ralo',
      'atascado', 'atascada', 'inodoro', 'desague', 'retrete', 'cisterna'],
  },
  locks: {
    label: 'Locks and doors', points: 25,
    words: ['lock', 'locks', 'key', 'keys', 'door lock', 'door handle', 'front door',
      'fechadura', 'chave', 'chaves', 'cerradura', 'llave', 'llaves'],
  },
  general: { label: 'General', points: 20, words: [] },
  appliances: {
    label: 'Appliances', points: 15,
    words: ['fridge', 'freezer', 'oven', 'washing machine', 'washer', 'dishwasher', 'dryer',
      'microwave', 'hob', 'cooker', 'stove', 'frigorifico', 'maquina de lavar',
      'forno', 'fogao', 'placa', 'nevera', 'lavadora', 'lavavajillas', 'horno',
      'vitroceramica', 'microondas'],
  },
  windows_walls: {
    label: 'Windows and walls', points: 15,
    words: ['window', 'windows', 'wall', 'walls', 'crack', 'cracked', 'mould', 'mold', 'damp',
      'shutter', 'shutters', 'janela', 'janelas', 'parede', 'humidade', 'bolor', 'estore',
      'persiana', 'ventana', 'ventanas', 'pared', 'grieta', 'moho', 'humedad'],
  },
  pests: {
    label: 'Pests', points: 15,
    words: ['mice', 'mouse', 'rat', 'rats', 'cockroach', 'cockroaches', 'ants', 'bedbugs',
      'bed bugs', 'pests', 'wasps', 'ratos', 'rato', 'baratas', 'barata', 'formigas',
      'ratones', 'raton', 'cucarachas', 'cucaracha', 'hormigas', 'plaga'],
  },
  common_areas: {
    label: 'Common areas, lift, intercom', points: 10,
    words: ['lift', 'elevator', 'intercom', 'buzzer', 'stairwell', 'stairs', 'hallway',
      'communal', 'garage', 'elevador', 'intercomunicador', 'escada', 'escadas',
      'ascensor', 'portero', 'escalera', 'garaje'],
  },
  noise: {
    label: 'Noise and neighbours', points: 5,
    words: ['noise', 'noisy', 'loud', 'neighbour', 'neighbours', 'neighbor', 'neighbors',
      'music', 'party', 'barulho', 'ruido', 'vizinho', 'vizinhos', 'vecino', 'vecinos', 'fiesta'],
  },
  billing: {
    label: 'Billing and paperwork', points: 0,
    words: ['rent', 'invoice', 'bill', 'receipt', 'deposit', 'contract', 'payment',
      'renda', 'fatura', 'factura', 'recibo', 'caucao', 'contrato', 'pagamento',
      'alquiler', 'fianza', 'pago'],
  },
};

export const CATEGORY_KEYS = Object.keys(CATEGORIES);

export const isCategory = (key) => Object.hasOwn(CATEGORIES, key);

/** @returns {string} a category key; 'general' when no keyword matches */
export function categorise(text) {
  // A gas leak is a safety matter, not a water leak.
  const toks = normalise(text).replace(/\b(gas leak|leaking gas|fuga de gas)\b/g, 'gas').split(' ');
  let best = 'general';
  let bestPoints = -1;
  for (const [key, c] of Object.entries(CATEGORIES)) {
    if (c.points > bestPoints && c.words.some((w) => hasPhrase(toks, w))) {
      best = key;
      bestPoints = c.points;
    }
  }
  return best;
}
