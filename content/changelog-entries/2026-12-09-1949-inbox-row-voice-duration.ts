import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-1949-inbox-row-voice-duration',
  date: '2026-12-09',
  title: {
    en: 'Inbox: a voice note in the chat list shows how long it is',
    es: 'Inbox: una nota de voz en la lista de chats muestra cuánto dura',
    pt: 'Inbox: uma nota de voz na lista de conversas mostra quanto dura',
  },
  items: [
    {
      product: 'inbox',
      en: 'When the last message of a WhatsApp chat is a voice note, its row now shows the microphone and the length (0:07) instead of "Voice message", like WhatsApp Web and Lines. A voice note without a known length still says "Voice message".',
      es: 'Cuando el último mensaje de un chat de WhatsApp es una nota de voz, su fila ahora muestra el micrófono y la duración (0:07) en lugar de "Mensaje de voz", como WhatsApp Web y Lines. Una nota de voz sin duración conocida sigue diciendo "Mensaje de voz".',
      pt: 'Quando a última mensagem de uma conversa do WhatsApp é uma nota de voz, a linha dela agora mostra o microfone e a duração (0:07) em vez de "Mensagem de voz", como o WhatsApp Web e o Lines. Uma nota de voz sem duração conhecida continua dizendo "Mensagem de voz".',
    },
  ],
} satisfies ChangelogEntry;
