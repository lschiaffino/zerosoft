import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-inbox-round-badges',
  date: '2026-12-07',
  title: {
    en: 'Inbox: round unread counters, like WhatsApp',
    es: 'Inbox: contadores de no leídos redondos, como WhatsApp',
    pt: 'Inbox: contadores de não lidas redondos, como o WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'In the Inbox chat list, the green unread counter and the @ for mentions are round, like WhatsApp Web and the Lines list. They were squares with slightly rounded corners. The zerosoft chat style and the Retro look keep them square, in both apps.',
      es: 'En la lista de chats de Inbox, el contador verde de no leídos y la @ de las menciones son redondos, como en WhatsApp Web y en la lista de Lines. Eran cuadrados con las esquinas apenas redondeadas. El estilo de chat zerosoft y el aspecto Retro los dejan cuadrados, en las dos apps.',
      pt: 'Na lista de conversas do Inbox, o contador verde de não lidas e o @ das menções são redondos, como no WhatsApp Web e na lista do Lines. Eram quadrados com os cantos levemente arredondados. O estilo de chat zerosoft e o aspecto Retro os mantêm quadrados, nos dois apps.',
    },
  ],
} satisfies ChangelogEntry;
