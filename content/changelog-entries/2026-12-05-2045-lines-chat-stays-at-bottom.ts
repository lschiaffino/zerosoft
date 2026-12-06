import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-2045-lines-chat-stays-at-bottom',
  date: '2026-12-05',
  title: {
    en: 'Lines: a chat opens on the last message and stays there',
    es: 'Lines: un chat se abre en el último mensaje y se queda ahí',
    pt: 'Lines: uma conversa abre na última mensagem e fica ali',
  },
  items: [
    {
      product: 'groups',
      en: 'When a link preview, a reaction or a quote finished loading after a chat opened, the last message ended up partly hidden under the message field. Now the chat stays on the last message, like WhatsApp Web and Inbox. If you scrolled up to read, it does not move.',
      es: 'Cuando la vista previa de un link, una reacción o una cita terminaban de cargar después de abrir un chat, el último mensaje quedaba tapado en parte por el campo de texto. Ahora el chat sigue en el último mensaje, como en WhatsApp Web y en Inbox. Si subiste a leer, no se mueve.',
      pt: 'Quando a prévia de um link, uma reação ou uma citação terminavam de carregar depois de abrir uma conversa, a última mensagem ficava em parte escondida pelo campo de texto. Agora a conversa fica na última mensagem, como no WhatsApp Web e no Inbox. Se você subiu para ler, ela não se mexe.',
    },
  ],
} satisfies ChangelogEntry;
