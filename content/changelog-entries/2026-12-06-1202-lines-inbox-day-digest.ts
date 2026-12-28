import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-1202-lines-inbox-day-digest',
  date: '2026-12-06',
  title: {
    en: 'Lines and Inbox: summary of the day with AI',
    es: 'Lines e Inbox: resumen del día con IA',
    pt: 'Lines e Inbox: resumo do dia com IA',
  },
  items: [
    {
      product: 'groups',
      en: 'The Today card at the top of the inbox can summarize the chats you had today with AI: a short overview and, for each chat, what happened, what is still pending and the mood of the contact. Click a chat to open it. It reads only the messages of today you can see (your lines and labels, phones hidden if you see them hidden, no internal notes), up to the 12 most recent chats, and saves nothing.',
      es: 'La tarjeta Hoy arriba de la bandeja puede resumir con IA los chats que tuviste hoy: un panorama corto y, por chat, qué pasó, qué quedó pendiente y el ánimo del contacto. Un clic en un chat lo abre. Lee solo los mensajes de hoy que ves (tus líneas y etiquetas, teléfonos ocultos si los ves ocultos, sin notas internas), hasta los 12 chats más recientes, y no guarda nada.',
      pt: 'O cartão Hoje no topo da caixa pode resumir com IA as conversas que você teve hoje: um panorama curto e, por conversa, o que aconteceu, o que ficou pendente e o ânimo do contato. Um clique numa conversa a abre. Lê só as mensagens de hoje que você vê (suas linhas e etiquetas, telefones ocultos se você os vê ocultos, sem notas internas), até as 12 conversas mais recentes, e não salva nada.',
    },
    {
      product: 'inbox',
      en: 'The same summary of the day in Inbox, with your own WhatsApp chats of today. The Today card now also shows up when nothing is waiting on you but you had chats today.',
      es: 'El mismo resumen del día en Inbox, con tus chats de WhatsApp de hoy. La tarjeta Hoy ahora también aparece cuando nada te espera pero tuviste chats hoy.',
      pt: 'O mesmo resumo do dia no Inbox, com as suas conversas de WhatsApp de hoje. O cartão Hoje agora também aparece quando nada espera por você mas você teve conversas hoje.',
    },
  ],
} satisfies ChangelogEntry;
