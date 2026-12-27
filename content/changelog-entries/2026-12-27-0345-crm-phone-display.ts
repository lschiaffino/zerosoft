import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-crm-phone-display',
  date: '2026-12-27',
  title: {
    en: 'CRM: phone numbers from more countries shown the right way',
    es: 'CRM: teléfonos de más países bien escritos',
    pt: 'CRM: telefones de mais países escritos do jeito certo',
  },
  items: [
    {
      product: 'crm',
      en: 'Numbers from Chile, Colombia, Uruguay, Spain and the UK now show with their usual grouping, the same as in Lines and Inbox, in lists, records, the preview, the work queue and calls. Before, a Spanish mobile could show as +34 6 0000 0001.',
      es: 'Los números de Chile, Colombia, Uruguay, España y Reino Unido ahora se ven con sus grupos de siempre, igual que en Lines e Inbox, en los listados, las fichas, la vista previa, la cola de trabajo y las llamadas. Antes un celular de España podía verse como +34 6 0000 0001.',
      pt: 'Os números do Chile, Colômbia, Uruguai, Espanha e Reino Unido agora aparecem com seus grupos de sempre, igual ao Lines e ao Inbox, nas listagens, nos registros, na prévia, na fila de trabalho e nas chamadas. Antes um celular da Espanha podia aparecer como +34 6 0000 0001.',
    },
    {
      product: 'crm',
      en: 'A number from another country keeps the spaces you typed, and a short +1 number no longer shows a made-up country code.',
      es: 'Un número de otro país queda con los espacios que escribiste, y un número +1 corto ya no muestra un código de país inventado.',
      pt: 'Um número de outro país fica com os espaços que você digitou, e um número +1 curto não mostra mais um código de país inventado.',
    },
  ],
} satisfies ChangelogEntry;
