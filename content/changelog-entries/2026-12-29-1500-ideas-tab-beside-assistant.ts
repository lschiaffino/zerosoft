import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1500-ideas-tab-beside-assistant',
  date: '2026-12-29',
  title: {
    en: 'The ideas tab no longer lands on top of the assistant',
    es: 'La pestaña de ideas ya no queda encima del asistente',
    pt: 'A aba de ideias não fica mais em cima do assistente',
  },
  items: [
    {
      product: 'platform',
      en: 'With the assistant open, the ideas and news tab now sits against the panel’s edge, the same way it sits against the window’s edge. Before, if you had widened the panel, the tab ended up on top of the chat, cut in half.',
      es: 'Con el asistente abierto, la pestaña de ideas y novedades ahora queda pegada al borde del panel, igual que al de la ventana. Antes, si habías agrandado el panel, la pestaña quedaba encima de la charla, cortada por la mitad.',
      pt: 'Com o assistente aberto, a aba de ideias e novidades agora fica encostada na borda do painel, igual à da janela. Antes, se você tinha alargado o painel, a aba ficava em cima da conversa, cortada pela metade.',
    },
  ],
} satisfies ChangelogEntry;
