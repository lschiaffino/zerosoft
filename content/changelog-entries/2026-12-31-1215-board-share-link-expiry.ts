import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1215-board-share-link-expiry',
  date: '2026-12-31',
  title: {
    en: 'Board: make the public link expire',
    es: 'Board: hacé que el link público venza',
    pt: 'Board: faça o link público expirar',
  },
  items: [
    {
      product: 'board',
      en: 'In the Share popover of a board, a new "Link expires" menu lets you choose 1 day, 7 days, 30 days or never. When the time is up, the read-only link and the images behind it stop opening, and the board shows as not shared in the list. To turn it back on, pick a new period: the link keeps the same address. Links you already shared do not expire until you choose a period.',
      es: 'En el popover Compartir de una pizarra, un menú nuevo "El link vence" te deja elegir 1 día, 7 días, 30 días o nunca. Cuando se cumple el plazo, el link de solo lectura y sus imágenes dejan de abrirse, y la pizarra figura como no compartida en la lista. Para reactivarlo, elegí un plazo nuevo: el link conserva la misma dirección. Los links que ya compartiste no vencen hasta que elijas un plazo.',
      pt: 'No popover Compartilhar de um quadro, um novo menu "O link expira" permite escolher 1 dia, 7 dias, 30 dias ou nunca. Quando o prazo acaba, o link somente leitura e as imagens dele deixam de abrir, e o quadro aparece como não compartilhado na lista. Para reativar, escolha um novo prazo: o link mantém o mesmo endereço. Os links que você já compartilhou não expiram até você escolher um prazo.',
    },
  ],
} satisfies ChangelogEntry;
