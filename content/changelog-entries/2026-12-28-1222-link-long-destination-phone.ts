import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1222-link-long-destination-phone',
  date: '2026-12-28',
  title: {
    en: 'Link: long destinations fit on a phone',
    es: 'Link: los destinos largos entran en el celular',
    pt: 'Link: destinos longos cabem no celular',
  },
  items: [
    {
      product: 'link',
      en: 'On a phone, a long destination in the Link list is cut with "…" instead of widening the row, so the list no longer scrolls sideways.',
      es: 'En el celular, un destino largo en la lista de Link se corta con "…" en vez de ensanchar la fila, y la lista ya no se mueve de costado.',
      pt: 'No celular, um destino longo na lista do Link é cortado com "…" em vez de alargar a linha, e a lista não rola mais para o lado.',
    },
  ],
} satisfies ChangelogEntry;
