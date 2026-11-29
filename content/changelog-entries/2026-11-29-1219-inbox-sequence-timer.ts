import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1219-inbox-sequence-timer',
  date: '2026-11-29',
  title: {
    en: 'Inbox: scheduled message sequences no longer stall between parts',
    es: 'Inbox: las secuencias programadas ya no se frenan entre partes',
    pt: 'Inbox: as sequências programadas não travam mais entre as partes',
  },
  items: [
    {
      product: 'inbox',
      en: 'A scheduled sequence of messages with short waits between parts sometimes stopped after a part and sent the rest only on the next run, minutes later. Each part now goes out after its wait in the same run.',
      es: 'Una secuencia programada de mensajes con esperas cortas entre partes a veces se frenaba después de una parte y mandaba el resto recién en la corrida siguiente, minutos después. Ahora cada parte sale después de su espera en la misma corrida.',
      pt: 'Uma sequência programada de mensagens com esperas curtas entre as partes às vezes parava depois de uma parte e enviava o resto só na execução seguinte, minutos depois. Agora cada parte sai depois da sua espera na mesma execução.',
    },
  ],
} satisfies ChangelogEntry;
