import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2230-wa-archive-no-reference',
  date: '2026-12-31',
  title: {
    en: 'Fewer false "archiving isn\'t syncing" warnings',
    es: 'Menos avisos falsos de "el archivado no se sincroniza"',
    pt: 'Menos avisos falsos de "o arquivamento não sincroniza"',
  },
  items: [
    {
      product: 'inbox',
      en: 'A chat with no message WhatsApp can point to no longer retries over and over, and failures from before you linked again no longer set off the warning.',
      es: 'Un chat sin un mensaje que WhatsApp pueda ubicar ya no se reintenta una y otra vez, y lo que falló antes de volver a vincular ya no hace saltar el aviso.',
      pt: 'Uma conversa sem uma mensagem que o WhatsApp consiga localizar não é mais tentada de novo e de novo, e o que falhou antes de vincular de novo não dispara mais o aviso.',
    },
    {
      product: 'groups',
      en: 'The same in Lines.',
      es: 'Lo mismo en Lines.',
      pt: 'O mesmo no Lines.',
    },
  ],
} satisfies ChangelogEntry;
