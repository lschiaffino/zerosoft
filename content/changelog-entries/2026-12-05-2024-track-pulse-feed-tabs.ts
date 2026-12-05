import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-2024-track-pulse-feed-tabs',
  date: '2026-12-05',
  title: {
    en: 'Track: long feed names fit their tab in Updates',
    es: 'Track: los feeds con nombre largo entran en su pestaña de Updates',
    pt: 'Track: feeds com nome longo cabem na sua aba em Updates',
  },
  items: [
    {
      product: 'track',
      en: 'In Updates, a feed with a long name ends in "…" in its tab (the full name shows on hover), and on a phone the open feed scrolls into view in the tab strip instead of being cut off at the edge.',
      es: 'En Updates, un feed con nombre largo termina en "…" en su pestaña (el nombre entero aparece al pasar el mouse), y en el teléfono el feed abierto se ve entero en la tira de pestañas en vez de quedar cortado contra el borde.',
      pt: 'Em Updates, um feed com nome longo termina em "…" na sua aba (o nome inteiro aparece ao passar o mouse), e no celular o feed aberto aparece inteiro na faixa de abas em vez de ficar cortado na borda.',
    },
    {
      product: 'track',
      en: 'In Track settings, Notifications, the link to your own summary settings now looks like a link.',
      es: 'En Ajustes de Track, Avisos, el link a tus propios ajustes del resumen ahora se ve como link.',
      pt: 'Em Ajustes do Track, Avisos, o link para os seus próprios ajustes do resumo agora aparece como link.',
    },
  ],
} satisfies ChangelogEntry;
