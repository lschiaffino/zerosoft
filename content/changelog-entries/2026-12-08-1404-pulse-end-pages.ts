import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1404-pulse-end-pages',
  date: '2026-12-08',
  title: {
    en: 'Pulse: end pages on the web analytics page',
    es: 'Pulse: páginas de salida en la analítica web',
    pt: 'Pulse: páginas de saída no analytics web',
  },
  items: [
    {
      product: 'pulse',
      en: 'The entry pages tile on the web analytics page has a second tab, End pages: the last page each visit saw before leaving, with visitors and visits, like PostHog\'s end paths. Click a row to filter the whole page by that path.',
      es: 'El bloque de páginas de entrada de la analítica web tiene una segunda pestaña, Páginas de salida: la última página que vio cada visita antes de irse, con visitantes y visitas, como las end paths de PostHog. Tocá una fila para filtrar toda la página por esa ruta.',
      pt: 'O bloco de páginas de entrada do analytics web tem uma segunda aba, Páginas de saída: a última página que cada visita viu antes de sair, com visitantes e visitas, como os end paths do PostHog. Clique em uma linha para filtrar a página inteira por esse caminho.',
    },
  ],
} satisfies ChangelogEntry;
