// The Simulate message dialog. Senders match seeded tenants, except two unknown numbers.
// 'again' repeats the open heating request at LIS-014, so it is flagged as a possible duplicate.
export const SAMPLE_MESSAGES = [
  { id: 'gas', label: 'Danger words', channel: 'whatsapp', from: '+351 913 482 207', text: 'Há um cheiro forte a gás na cozinha' },
  { id: 'again', label: 'Reported before', channel: 'whatsapp', from: '+351 912 345 678', text: 'Still no heating!! The flat is freezing' },
  { id: 'flood', label: 'Danger words', channel: 'whatsapp', from: '+351 916 220 419', text: 'Water is pouring through the bathroom ceiling' },
  { id: 'hot-water', label: 'Spanish', channel: 'email', from: 'diego.herrera@example.com', text: 'No tenemos agua caliente desde ayer' },
  { id: 'negation', label: 'Not a danger', channel: 'whatsapp', from: '+34 655 080 412', text: 'No hay olor a gas, solo queremos revisar la caldera' },
  { id: 'unknown', label: 'Unknown sender', channel: 'whatsapp', from: '+34 622 918 340', text: 'The lift is stuck again' },
  { id: 'address', label: 'Names the address', channel: 'whatsapp', from: '+351 926 118 340', text: 'The washing machine at Rua da Prata 88 does not drain' },
  { id: 'noise', label: 'Portuguese', channel: 'whatsapp', from: '+351 934 270 990', text: 'Os vizinhos fazem barulho todas as noites' },
  { id: 'vague', label: 'Unclear message', channel: 'email', from: 'sam.okafor@example.com', text: 'Can someone look at the thing by the door?' },
  { id: 'photo', label: 'Photo only', channel: 'whatsapp', from: '+34 655 110 284', type: 'image', text: '', title: 'A photo without any text' },
  { id: 'toilet', label: 'Flagged tenant', channel: 'whatsapp', from: '+351 936 005 521', text: 'Our toilet is blocked and it is the only one' },
];
