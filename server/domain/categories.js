// Step 2 of triage: keyword rules pick one category. When several match, the
// one with the highest base points wins. When none match, it is General.
import { normalise, hasNear } from './text.js';

export const CATEGORIES = {
  water_leak: {
    label: 'Water leak', points: 40,
    words: ['leak*', 'drip*', 'water damage', 'water coming through', 'wet patch', 'puddle*', 'pinga*', 'pingo*', 'fuga', 'infiltrac*', 'perde agua', 'perder agua', 'deita agua', 'poca de agua', 'gote*', 'pierde agua', 'perdiendo agua', 'charco*', 'filtracion*'],
  },
  heating: {
    label: 'Heating or hot water', points: 30,
    words: ['heat', 'heating', 'heater*', 'radiator*', 'boiler*', 'hot water', 'freezing', 'shower|showers + cold|freezing|lukewarm', 'aqueciment*', 'aquecedor*', 'caldeira*', 'esquentador*', 'termoacumulador', 'radiador*', 'agua quente', 'duche|banho|agua + fria|gelada|morna', 'calefaccion', 'caldera*', 'calentador*', 'agua caliente', 'termo', 'estufa*', 'ducha|agua + fria|helada|templada'],
  },
  electrical: {
    label: 'Electrical', points: 25,
    words: ['power', 'electric*', 'socket*', 'outlet*', 'plug', 'plugs', 'light', 'lights', 'light switch', 'bulb*', 'fuse*', 'breaker*', 'trip switch', 'trips', 'tripping', 'extractor fan', 'eletric*', 'luz', 'luzes', 'tomada*', 'interruptor*', 'lampada*', 'disjuntor*', 'quadro', 'enchufe*', 'fusible*', 'luces', 'bombilla*', 'plomos', 'diferencial'],
  },
  drains: {
    label: 'Drains and toilets', points: 25,
    words: ['drain*', 'blocked', 'clogged', 'toilet*', 'loo', 'flush*', 'sewage', 'cistern', 'entupi*', 'sanita*', 'retrete', 'autoclismo', 'esgoto*', 'ralo', 'atasc*', 'inodoro', 'vater', 'desague*', 'desagua', 'no traga', 'cisterna', 'alcantarilla*'],
  },
  locks: {
    label: 'Locks and doors', points: 25,
    words: ['lock', 'locks', 'key', 'keys', 'door lock', 'door handle', 'front door', 'entrance door', 'fechadura*', 'chave', 'chaves', 'macaneta', 'porta da rua', 'porta de entrada', 'porta da entrada', 'porta de casa', 'porta principal', 'porta + nao tranca|nao fecha', 'cerradura*', 'llave', 'llaves', 'bombin', 'manilla', 'puerta de entrada', 'puerta de la entrada', 'puerta de casa', 'puerta del piso', 'puerta principal', 'puerta de la calle', 'puerta + no cierra|no se cierra'],
  },
  general: { label: 'General', points: 20, words: ['tap', 'taps', 'torneira*', 'grifo*'] },
  appliances: {
    label: 'Appliances', points: 15,
    words: ['fridge*', 'freezer', 'oven', 'washing machine', 'washer', 'dishwasher*', 'dryer', 'microwave', 'hob', 'cooker', 'stove', 'frigorific*', 'maquina de lavar', 'maquina da loica', 'maquina da roupa', 'maquina de secar', 'forno', 'fogao', 'placa', 'exaustor', 'micro ondas', 'nevera', 'frigo', 'congelador', 'lavadora', 'lavavajillas', 'secadora', 'horno', 'vitro*', 'microondas', 'campana'],
  },
  windows_walls: {
    label: 'Windows and walls', points: 15,
    words: ['window*', 'wall', 'walls', 'crack*', 'mould*', 'mold*', 'damp', 'draught*', 'blind', 'blinds', 'shutter*', 'curtain*', 'tile', 'tiles', 'paint', 'painting', 'repaint*', 'scratch*', 'janela*', 'parede*', 'humidade*', 'bolor', 'mofo', 'estore*', 'persiana*', 'azulejo*', 'pintura', 'pintar', 'tinta', 'cortin*', 'racha*', 'ventana*', 'pared', 'paredes', 'grieta*', 'moho', 'humedad*'],
  },
  pests: {
    label: 'Pests', points: 15,
    words: ['mice', 'mouse', 'rat', 'rats', 'cockroach*', 'ants', 'bedbug*', 'bed bug*', 'pest', 'pests', 'wasp*', 'insects', 'ratos', 'rato', 'barata*', 'formiga*', 'percevejo*', 'bichos', 'vespa*', 'raton*', 'cucaracha*', 'hormiga*', 'chinche*', 'avispa*', 'plaga*'],
  },
  common_areas: {
    label: 'Common areas, lift, intercom', points: 10,
    words: ['lift', 'lifts', 'elevator*', 'intercom', 'buzzer', 'doorbell', 'stairwell', 'stairs', 'staircase', 'hallway', 'communal', 'garage', 'rubbish', 'bins', 'elevador*', 'intercomunicador', 'campainha', 'escada*', 'garagem', 'condominio', 'lixo', 'ascensor*', 'portero', 'telefonillo', 'escalera*', 'garaje', 'rellano', 'basura*', 'portal', 'zonas comunes'],
  },
  noise: {
    label: 'Noise and neighbours', points: 5,
    words: ['nois*', 'loud', 'neighbour*', 'neighbor*', 'music', 'party', 'parties', 'barking', 'barulh*', 'ruido*', 'vizinh*', 'musica', 'festa*', 'ladrar', 'vecin*', 'fiesta*', 'ladra', 'ladrando'],
  },
  billing: {
    label: 'Billing and paperwork', points: 0,
    words: ['rent', 'invoice*', 'bill', 'bills', 'receipt*', 'deposit', 'contract*', 'lease', 'payment*', 'pay', 'pet', 'pets', 'cat', 'dog', 'renda', 'fatura*', 'recibo*', 'caucao', 'contrat*', 'pagament*', 'pagar', 'iban', 'animal*', 'gato', 'cao', 'alquiler', 'factura*', 'fianza', 'pago', 'mascota*', 'perro'],
  },
};

export const CATEGORY_KEYS = Object.keys(CATEGORIES);

export const isCategory = (key) => Object.hasOwn(CATEGORIES, key);

/** @returns {string|null} a category key; null when no keyword matches */
export function matchCategory(text) {
  // A gas leak is a safety matter, not a water leak.
  const toks = normalise(text).replace(/\b(gas leak|leaking gas|fuga de gas)\b/g, 'gas').split(' ');
  let best = null;
  let bestPoints = -1;
  for (const [key, c] of Object.entries(CATEGORIES)) {
    if (c.points > bestPoints && c.words.some((w) => hasNear(toks, w))) {
      best = key;
      bestPoints = c.points;
    }
  }
  return best;
}

export const categorise = (text) => matchCategory(text) ?? 'general';
