// Finds a property we manage named in a message. Only a suggestion: staff confirm it.
import { normalise } from './text.js';

// People leave these out or write them differently: "Prata 88" is "Rua da Prata 88".
const STREET = ['rua', 'r', 'av', 'avenida', 'calle', 'c', 'carrer', 'praca', 'plaza', 'travessa', 'de', 'da', 'do', 'dos', 'das', 'del', 'la', 'el'];
const FILL = `(?:(?:${STREET.join('|')}) )*`;

function patterns({ ref, address }) {
  const [code, n] = normalise(ref).split(' ');
  const [street, ...unit] = address.split(',');
  const words = normalise(street).split(' ');
  const number = words.pop();
  const name = words.filter((w) => !STREET.includes(w)).join(` ${FILL}`);
  const unitText = normalise(unit.join(' '));
  return {
    ref: new RegExp(`\\b${code} ?0*${Number(n)}\\b`),
    street: new RegExp(`\\b${name} (?:(?:n|no|nr|num|numero|number) (?:o )?)?${number}\\b|\\b${number} ${FILL}${name}\\b`),
    unit: unitText && new RegExp(`\\b${number} ${unitText}\\b`),
  };
}

/**
 * The code ("LIS-014") is the surest, then street, number and floor, then street and number alone, which can fit several flats.
 * @param {string} text
 * @param {{ref: string, address: string}[]} properties
 */
export function propertiesIn(text, properties) {
  const t = normalise(text);
  const all = properties.map((p) => ({ p, find: patterns(p) }));
  const byRef = all.filter(({ find }) => find.ref.test(t));
  const byStreet = all.filter(({ find }) => find.street.test(t));
  const byUnit = byStreet.filter(({ find }) => find.unit && find.unit.test(t));
  return [byRef, byUnit, byStreet].find((list) => list.length)?.slice(0, 3).map(({ p }) => p) ?? [];
}
