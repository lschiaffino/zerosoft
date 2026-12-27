import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1427-pulse-time-on-page',
  date: '2026-12-19',
  title: {
    en: 'Pulse: average time on page',
    es: 'Pulse: tiempo promedio en cada página',
    pt: 'Pulse: tempo médio em cada página',
  },
  items: [
    {
      product: 'pulse',
      en: 'Top pages on the web dashboard has a new Avg. time column: how long visitors stay on each page before opening the next one in the same visit. The last page of a visit has no next page, so it shows no time, and a tab left open counts 30 minutes at most. It follows the page filters.',
      es: 'Las páginas principales del tablero web tienen una columna nueva, Tiempo prom.: cuánto se quedan tus visitantes en cada página antes de abrir la siguiente en la misma visita. La última página de una visita no tiene siguiente, así que no muestra tiempo, y una pestaña olvidada cuenta 30 minutos como mucho. Sigue los filtros de la página.',
      pt: 'As páginas principais do painel web têm uma coluna nova, Tempo médio: quanto tempo seus visitantes ficam em cada página antes de abrir a seguinte na mesma visita. A última página de uma visita não tem seguinte, então não mostra tempo, e uma aba esquecida conta no máximo 30 minutos. Segue os filtros da página.',
    },
  ],
} satisfies ChangelogEntry;
