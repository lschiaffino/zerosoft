import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-0137-wa-chat-tone',
  date: '2026-12-24',
  title: {
    en: 'Lines and Inbox: a notification tone for each chat',
    es: 'Lines e Inbox: un tono de notificación para cada chat',
    pt: 'Lines e Inbox: um tom de notificação para cada conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'Chat details now have Notification tone, like the custom notifications of WhatsApp on the phone: pick one of five tones so you know which chat wrote without looking, or None to keep it silent without muting it (it still counts as unread). Each tone plays once when you pick it. Saved in this browser, like the sound switch in Settings.',
      es: 'Los detalles del chat ahora tienen Tono de notificación, como las notificaciones personalizadas de WhatsApp en el teléfono: elegí uno de cinco tonos para saber qué chat escribió sin mirar, o Ninguno para que no suene sin silenciarlo (sigue contando como no leído). Cada tono suena una vez al elegirlo. Queda guardado en este navegador, como el interruptor del sonido en Ajustes.',
      pt: 'Os detalhes da conversa agora têm Tom de notificação, como as notificações personalizadas do WhatsApp no celular: escolha um de cinco tons para saber qual conversa escreveu sem olhar, ou Nenhum para que não toque sem silenciar (continua contando como não lida). Cada tom toca uma vez ao escolher. Fica salvo neste navegador, como a chave do som em Ajustes.',
    },
    {
      product: 'inbox',
      en: 'The contact info of a WhatsApp chat has Notification tone too: five tones or None, saved in this browser.',
      es: 'La info del contacto de un chat de WhatsApp también tiene Tono de notificación: cinco tonos o Ninguno, guardado en este navegador.',
      pt: 'Os dados do contato de uma conversa do WhatsApp também têm Tom de notificação: cinco tons ou Nenhum, salvo neste navegador.',
    },
  ],
} satisfies ChangelogEntry;
