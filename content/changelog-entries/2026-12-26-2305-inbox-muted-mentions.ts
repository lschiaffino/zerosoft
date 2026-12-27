import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-2305-inbox-muted-mentions',
  date: '2026-12-26',
  title: {
    en: 'Inbox: a muted WhatsApp group still notifies you when someone mentions you',
    es: 'Inbox: un grupo de WhatsApp silenciado te avisa igual cuando te mencionan',
    pt: 'Inbox: um grupo de WhatsApp silenciado avisa mesmo assim quando mencionam você',
  },
  items: [
    {
      product: 'inbox',
      en: 'Like WhatsApp: when you mute a group, a message that mentions your account or replies to one of your messages still sends a notification. Everything else in the group stays silent, and muted one to one chats stay silent too.',
      es: 'Como en WhatsApp: si silenciás un grupo, un mensaje que menciona a tu cuenta o responde a uno de tus mensajes te manda el aviso igual. El resto del grupo sigue en silencio, y los chats uno a uno silenciados también.',
      pt: 'Como no WhatsApp: se você silenciar um grupo, uma mensagem que menciona a sua conta ou responde a uma mensagem sua envia o aviso mesmo assim. O resto do grupo continua em silêncio, e as conversas individuais silenciadas também.',
    },
  ],
} satisfies ChangelogEntry;
