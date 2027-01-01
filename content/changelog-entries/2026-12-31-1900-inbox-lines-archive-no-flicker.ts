import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1900-inbox-lines-archive-no-flicker',
  date: '2026-12-31',
  title: {
    en: 'Archiving quickly no longer makes chats come back for a moment',
    es: 'Archivar rápido ya no hace que los chats vuelvan por un momento',
    pt: 'Arquivar rápido não faz mais as conversas voltarem por um instante',
  },
  items: [
    {
      product: 'inbox',
      en: 'Archiving one chat after another with E, a chat sometimes disappeared, came back to the list and disappeared again. Now it leaves once and stays out.',
      es: 'Al archivar un chat tras otro con E, a veces uno desaparecía, volvía a la lista y desaparecía de nuevo. Ahora sale una vez y no vuelve.',
      pt: 'Ao arquivar uma conversa atrás da outra com E, às vezes uma sumia, voltava para a lista e sumia de novo. Agora ela sai uma vez e não volta.',
    },
    {
      product: 'groups',
      en: 'The same in Lines: an archived or snoozed chat no longer reappears for a moment while WhatsApp confirms.',
      es: 'Lo mismo en Lines: un chat archivado o pospuesto ya no reaparece un momento mientras WhatsApp confirma.',
      pt: 'O mesmo no Lines: uma conversa arquivada ou adiada não reaparece por um instante enquanto o WhatsApp confirma.',
    },
  ],
} satisfies ChangelogEntry;
