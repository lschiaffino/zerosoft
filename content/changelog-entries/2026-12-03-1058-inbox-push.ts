import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-03-1058-inbox-push',
  date: '2026-12-03',
  title: {
    en: 'Inbox: notifications for new WhatsApp messages',
    es: 'Inbox: avisos de los mensajes nuevos de WhatsApp',
    pt: 'Inbox: notificações das mensagens novas do WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'Turn on Settings › Notifications in Inbox and each new WhatsApp message arrives as a notification on this browser and on the phone where you installed zerosoft, with the chat name and the message, like WhatsApp. Tapping it opens the chat. Muted chats, history and your own messages do not notify. Before, Inbox had no notifications.',
      es: 'Prendé Ajustes › Avisos en Inbox y cada mensaje nuevo de WhatsApp llega como aviso a este navegador y al teléfono donde instalaste zerosoft, con el nombre del chat y el mensaje, como WhatsApp. Tocarlo abre el chat. Los chats silenciados, el historial y tus propios mensajes no avisan. Antes Inbox no tenía avisos.',
      pt: 'Ligue Ajustes › Notificações no Inbox e cada mensagem nova do WhatsApp chega como notificação neste navegador e no celular onde você instalou o zerosoft, com o nome da conversa e a mensagem, como o WhatsApp. Tocar nela abre a conversa. Conversas silenciadas, o histórico e suas próprias mensagens não avisam. Antes o Inbox não tinha notificações.',
    },
  ],
} satisfies ChangelogEntry;
