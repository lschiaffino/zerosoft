import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-2350-wa-push-previews',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: notifications without previews, like WhatsApp Web',
    es: 'Lines e Inbox: avisos sin vista previa, como WhatsApp Web',
    pt: 'Lines e Inbox: avisos sem prévia, como o WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'Like Settings › Notifications › Show previews in WhatsApp Web: in Lines, Settings › Apps has Show previews. Turned off, the notification of a new message says which chat it is from but not what it says. It applies to this browser.',
      es: 'Como Ajustes › Notificaciones › Mostrar vistas previas de WhatsApp Web: en Lines, Ajustes › Apps tiene Mostrar vistas previas. Apagado, el aviso de un mensaje nuevo dice de qué chat es pero no lo que dice. Vale para este navegador.',
      pt: 'Como Configurações › Notificações › Mostrar prévias do WhatsApp Web: no Lines, Ajustes › Apps tem Mostrar prévias. Desligado, o aviso de uma mensagem nova diz de qual conversa é, mas não o que ela diz. Vale para este navegador.',
    },
    {
      product: 'inbox',
      en: 'The same switch in Inbox, in Settings › Notifications, for WhatsApp messages. Notifications of the other apps keep their text.',
      es: 'El mismo interruptor en Inbox, en Ajustes › Notificaciones, para los mensajes de WhatsApp. Los avisos de las otras apps siguen con su texto.',
      pt: 'O mesmo interruptor no Inbox, em Ajustes › Notificações, para as mensagens de WhatsApp. Os avisos dos outros apps continuam com o texto.',
    },
  ],
} satisfies ChangelogEntry;
