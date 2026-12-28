import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-1300-lines-kanban-time-contrast',
  date: '2026-12-09',
  title: {
    en: 'Lines: the time on each kanban card is easier to read',
    es: 'Lines: la hora de cada tarjeta del kanban se lee mejor',
    pt: 'Lines: o horário de cada cartão do kanban fica mais fácil de ler',
  },
  items: [
    {
      product: 'groups',
      en: 'In the inbox kanban, the red time of an overdue chat was too faint on the open card in dark mode and in Retro with the mouse over it, and in Retro dark the amber and red times on the open card were hard to read. They now have enough contrast in every look, in light and dark. A muted chat shows its time and unread count in gray, as in the chat list.',
      es: 'En el kanban de la bandeja, la hora roja de un chat vencido se leía mal en la tarjeta abierta en oscuro y en Retro con el mouse encima, y en Retro oscuro la hora ámbar y la roja casi no se leían en la tarjeta abierta. Ahora tienen contraste suficiente en todos los aspectos, en claro y en oscuro. Un chat silenciado muestra la hora y el contador sin leer en gris, como en la lista de chats.',
      pt: 'No kanban da caixa de entrada, o horário vermelho de uma conversa atrasada ficava difícil de ler no cartão aberto no escuro e no Retro com o mouse em cima, e no Retro escuro os horários âmbar e vermelho quase não se liam no cartão aberto. Agora têm contraste suficiente em todos os visuais, no claro e no escuro. Uma conversa silenciada mostra o horário e o contador de não lidas em cinza, como na lista de conversas.',
    },
  ],
} satisfies ChangelogEntry;
