import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-2358-wa-event-starts-box',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: the date and time of a new event without a gray box',
    es: 'Lines e Inbox: la fecha y la hora de un evento nuevo sin caja gris',
    pt: 'Lines e Inbox: a data e a hora de um evento novo sem caixa cinza',
  },
  items: [
    {
      product: 'groups',
      en: 'In New event, Starts and Ends had a gray frame around the date and the time that touched the fields. Now they line up like the other fields of the dialog, in the five looks. The same in Inbox.',
      es: 'En Evento nuevo, Empieza y Termina tenían un marco gris alrededor de la fecha y la hora que tocaba los campos. Ahora se alinean como los otros campos del diálogo, en los cinco aspectos. Lo mismo en Inbox.',
      pt: 'Em Novo evento, Começa e Termina tinham uma moldura cinza em volta da data e da hora que encostava nos campos. Agora ficam alinhados como os outros campos do diálogo, nos cinco visuais. O mesmo no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
