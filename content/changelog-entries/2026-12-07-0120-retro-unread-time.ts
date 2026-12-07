import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-0120-retro-unread-time',
  date: '2026-12-07',
  title: {
    en: 'Retro look: the time of an unread chat is readable',
    es: 'Aspecto Retro: la hora de un chat sin leer se lee',
    pt: 'Visual Retro: o horário de uma conversa não lida dá para ler',
  },
  items: [
    {
      product: 'groups',
      en: 'In the Retro look in dark, the time of an unread chat in the list was teal on black and almost vanished under the mouse. It is now a lighter teal, and white on a selected row.',
      es: 'En el aspecto Retro en oscuro, la hora de un chat sin leer en la lista iba en verde azulado sobre negro y casi desaparecía con el mouse encima. Ahora es un verde azulado más claro, y blanca en una fila seleccionada.',
      pt: 'No visual Retro no escuro, o horário de uma conversa não lida na lista era verde-azulado sobre preto e quase sumia com o mouse em cima. Agora é um verde-azulado mais claro, e branco em uma linha selecionada.',
    },
    {
      product: 'inbox',
      en: 'The same in the Inbox list, where a checked row no longer hides the time.',
      es: 'Lo mismo en la lista de Inbox, donde una fila marcada ya no esconde la hora.',
      pt: 'O mesmo na lista do Inbox, onde uma linha marcada não esconde mais o horário.',
    },
  ],
} satisfies ChangelogEntry;
