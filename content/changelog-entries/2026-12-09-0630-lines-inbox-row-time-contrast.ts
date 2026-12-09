import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-0630-lines-inbox-row-time-contrast',
  date: '2026-12-09',
  title: {
    en: 'Lines and Inbox: the time on each chat row is easier to read',
    es: 'Lines e Inbox: la hora de cada chat en la lista se lee mejor',
    pt: 'Lines e Inbox: o horário de cada conversa na lista fica mais fácil de ler',
  },
  items: [
    {
      product: 'groups',
      en: 'The time on the right of each chat in the list was too faint in some cases: the green of an unread chat in light mode, the gray on the open row in dark mode, and the amber and red clocks of a chat waiting for a reply or overdue. They now have enough contrast in every look, in light and dark, on hover and on the open row. An unread chat still shows its time in the accent color.',
      es: 'La hora a la derecha de cada chat de la lista se leía mal en algunos casos: el verde de un chat sin leer en claro, el gris en la fila abierta en oscuro, y el ámbar y el rojo de un chat que espera respuesta o está vencido. Ahora tienen contraste suficiente en todos los aspectos, en claro y en oscuro, con el mouse encima y en la fila abierta. Un chat sin leer sigue mostrando la hora en el color de acento.',
      pt: 'O horário à direita de cada conversa da lista ficava difícil de ler em alguns casos: o verde de uma conversa não lida no claro, o cinza na linha aberta no escuro, e o âmbar e o vermelho de uma conversa esperando resposta ou atrasada. Agora têm contraste suficiente em todos os visuais, no claro e no escuro, com o mouse em cima e na linha aberta. Uma conversa não lida continua mostrando o horário na cor de destaque.',
    },
    {
      product: 'inbox',
      en: 'The same in the Inbox chat list, including a checked row.',
      es: 'Lo mismo en la lista de chats de Inbox, también en una fila marcada.',
      pt: 'O mesmo na lista de conversas do Inbox, inclusive em uma linha marcada.',
    },
  ],
} satisfies ChangelogEntry;
