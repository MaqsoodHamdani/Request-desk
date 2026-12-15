// The Simulate message dialog. Senders match seeded tenants, except one unknown number.
export const SAMPLE_MESSAGES = [
  { id: 'gas', label: 'Gas smell (Portuguese)', channel: 'whatsapp', from: '+351 913 482 207', text: 'Há um cheiro forte a gás na cozinha' },
  { id: 'flood', label: 'Water through the ceiling', channel: 'whatsapp', from: '+351 916 220 419', text: 'Water is pouring through the bathroom ceiling' },
  { id: 'hot-water', label: 'No hot water (Spanish)', channel: 'email', from: 'diego.herrera@example.com', text: 'No tenemos agua caliente desde ayer' },
  { id: 'negation', label: 'Not a gas smell (negation)', channel: 'whatsapp', from: '+34 655 080 412', text: 'No hay olor a gas, solo queremos revisar la caldera' },
  { id: 'unknown', label: 'Unknown sender', channel: 'whatsapp', from: '+34 622 918 340', text: 'The lift is stuck again' },
  { id: 'noise', label: 'Noisy neighbours (Portuguese)', channel: 'whatsapp', from: '+351 934 270 990', text: 'Os vizinhos fazem barulho todas as noites' },
  { id: 'vague', label: 'No category found', channel: 'email', from: 'sam.okafor@example.com', text: 'Can someone look at the thing by the door?' },
  { id: 'toilet', label: 'Only toilet blocked, flagged tenant', channel: 'whatsapp', from: '+351 936 005 521', text: 'Our toilet is blocked and it is the only one' },
];
