import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2230-wa-archive-no-reference',
  date: '2026-12-31',
  title: {
    en: 'Chats with no messages archive on WhatsApp too',
    es: 'Los chats sin mensajes también se archivan en WhatsApp',
    pt: 'Conversas sem mensagens também são arquivadas no WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'Chats with no messages (or groups with no message WhatsApp can point to) now archive on your phone too: we send the chat\'s last activity instead of a message. Before they failed again and again and set off the warning right after linking again.',
      es: 'Los chats sin mensajes (o los grupos sin un mensaje que WhatsApp pueda ubicar) ahora también se archivan en tu teléfono: mandamos la última actividad del chat en vez de un mensaje. Antes fallaban una y otra vez y hacían saltar el aviso al rato de volver a vincular.',
      pt: 'Conversas sem mensagens (ou grupos sem uma mensagem que o WhatsApp consiga localizar) agora também são arquivadas no celular: mandamos a última atividade da conversa em vez de uma mensagem. Antes falhavam de novo e de novo e disparavam o aviso logo depois de vincular de novo.',
    },
    {
      product: 'groups',
      en: 'The same in Lines.',
      es: 'Lo mismo en Lines.',
      pt: 'O mesmo no Lines.',
    },
  ],
} satisfies ChangelogEntry;
