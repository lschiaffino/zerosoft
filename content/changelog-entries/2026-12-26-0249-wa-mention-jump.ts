import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0249-wa-mention-jump',
  date: '2026-12-26',
  title: {
    en: 'Lines and Inbox: the @ takes you to each unread mention in a group',
    es: 'Lines e Inbox: la @ te lleva a cada mención sin leer de un grupo',
    pt: 'Lines e Inbox: o @ leva você a cada menção não lida de um grupo',
  },
  items: [
    {
      product: 'groups',
      en: 'Like WhatsApp: when a group has unread messages that mention the line or reply to one of its messages, an @ shows above the button to go to the latest message. Each click takes you to the next one, oldest first, and marks it; the number says how many are left. They count as read when you scroll past them, reach the end of the chat or send a message.',
      es: 'Como en WhatsApp: cuando un grupo tiene sin leer mensajes que mencionan a la línea o responden a uno suyo, aparece una @ arriba del botón para ir al último mensaje. Cada clic te lleva al siguiente, del más viejo al más nuevo, y lo marca; el número dice cuántos quedan. Cuentan como leídos cuando pasan por la pantalla, al llegar al final del chat o al mandar un mensaje.',
      pt: 'Como no WhatsApp: quando um grupo tem mensagens não lidas que mencionam a linha ou respondem a uma mensagem dela, aparece um @ acima do botão de ir para a última mensagem. Cada clique leva à próxima, da mais antiga para a mais nova, e a destaca; o número diz quantas faltam. Contam como lidas quando passam pela tela, ao chegar ao fim da conversa ou ao enviar uma mensagem.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp groups in Inbox, for mentions of your account and replies to your messages.',
      es: 'Lo mismo en los grupos de WhatsApp de Inbox, con las menciones a tu cuenta y las respuestas a tus mensajes.',
      pt: 'O mesmo nos grupos de WhatsApp do Inbox, com as menções à sua conta e as respostas às suas mensagens.',
    },
  ],
} satisfies ChangelogEntry;
