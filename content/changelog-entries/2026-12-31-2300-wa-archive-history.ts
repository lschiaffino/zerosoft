import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2300-wa-archive-history',
  date: '2026-12-31',
  title: {
    en: 'Archive history in Inbox and Lines',
    es: 'Historial de archivado en Inbox y Lines',
    pt: 'Histórico de arquivamento no Inbox e no Lines',
  },
  items: [
    {
      product: 'inbox',
      en: 'In Archived › Archive history you see every chat you archived or unarchived, when, from where (here, several at once, the assistant, snooze, your phone) and whether it reached WhatsApp. The assistant can answer "what did I archive last?" too. It starts recording today.',
      es: 'En Archivados › Historial de archivado ves cada chat que archivaste o desarchivaste, cuándo, desde dónde (acá, varios a la vez, el asistente, posponer, tu teléfono) y si llegó a WhatsApp. El asistente también puede contestar "¿qué archivé último?". Empieza a guardar desde hoy.',
      pt: 'Em Arquivadas › Histórico de arquivamento você vê cada conversa que arquivou ou desarquivou, quando, de onde (aqui, várias de uma vez, o assistente, adiar, seu celular) e se chegou ao WhatsApp. O assistente também responde "o que arquivei por último?". Começa a registrar a partir de hoje.',
    },
    {
      product: 'groups',
      en: 'The same in Lines, with who did it, and only for the chats each person can see.',
      es: 'Lo mismo en Lines, con quién lo hizo, y solo con los chats que cada persona puede ver.',
      pt: 'O mesmo no Lines, com quem fez, e só com as conversas que cada pessoa pode ver.',
    },
  ],
} satisfies ChangelogEntry;
