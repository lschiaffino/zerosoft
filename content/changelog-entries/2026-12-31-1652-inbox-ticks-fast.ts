import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1652-inbox-ticks-fast',
  date: '2026-12-31',
  title: {
    en: 'Inbox: WhatsApp ticks update quickly with thousands of chats',
    es: 'Inbox: las tildes de WhatsApp se actualizan rápido con miles de chats',
    pt: 'Inbox: os tiques do WhatsApp são atualizados rápido com milhares de conversas',
  },
  items: [
    {
      product: 'inbox',
      en: 'Each delivered or read tick now looks up only its own message. Before, on accounts with many chats, a tick could take seconds and slow down everything else.',
      es: 'Cada tilde de entregado o leído ahora busca solo su mensaje. Antes, en cuentas con muchos chats, una tilde podía tardar segundos y frenar todo lo demás.',
      pt: 'Cada tique de entregue ou lido agora procura só a própria mensagem. Antes, em contas com muitas conversas, um tique podia levar segundos e deixar todo o resto lento.',
    },
  ],
} satisfies ChangelogEntry;
