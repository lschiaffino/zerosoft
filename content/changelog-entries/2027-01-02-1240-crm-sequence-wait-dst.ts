import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-crm-sequence-wait-dst',
  date: '2027-01-02',
  title: {
    en: 'Sequence waits keep their time when the clocks change',
    es: 'Las esperas de las secuencias mantienen la hora cuando cambia el horario',
    pt: 'As esperas das sequências mantêm o horário quando o relógio muda',
  },
  items: [
    {
      product: 'crm',
      en: 'A wait of a few days in a sequence now lands at the same local time even if daylight saving starts or ends in between. Before, the next email moved an hour, and one due near the end of the sending window could slip to the next day.',
      es: 'Una espera de unos días en una secuencia ahora termina a la misma hora local aunque en el medio empiece o termine el horario de verano. Antes, el siguiente email se corría una hora, y uno que tocaba cerca del cierre de la ventana de envío podía pasar al día siguiente.',
      pt: 'Uma espera de alguns dias numa sequência agora termina no mesmo horário local mesmo que o horário de verão comece ou termine no meio. Antes, o próximo email mudava uma hora, e um que caía perto do fim da janela de envio podia passar para o dia seguinte.',
    },
  ],
} satisfies ChangelogEntry;
