import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1413-pulse-active-hours',
  date: '2026-12-08',
  title: {
    en: 'Pulse: active hours on the web analytics page',
    es: 'Pulse: horas activas en la analítica web',
    pt: 'Pulse: horas ativas no analytics web',
  },
  items: [
    {
      product: 'pulse',
      en: 'The web analytics page shows when your site gets visits: a grid of the seven days of the week by the 24 hours, shaded by visitors or by pageviews, like PostHog\'s active hours. Hours are in the project\'s time zone (set it in the project settings), and the grid follows the date range and the filters on the page. Hover a cell to see its number.',
      es: 'La analítica web muestra cuándo recibe visitas tu sitio: una grilla de los siete días de la semana por las 24 horas, sombreada por visitantes o por páginas vistas, como las horas activas de PostHog. Las horas están en la zona horaria del proyecto (se elige en los ajustes del proyecto), y la grilla sigue el rango de fechas y los filtros de la página. Pasá el mouse por una celda para ver su número.',
      pt: 'O analytics web mostra quando o seu site recebe visitas: uma grade dos sete dias da semana pelas 24 horas, sombreada por visitantes ou por visualizações, como as horas ativas do PostHog. As horas ficam no fuso horário do projeto (escolha nos ajustes do projeto), e a grade segue o período e os filtros da página. Passe o mouse sobre uma célula para ver o número.',
    },
  ],
} satisfies ChangelogEntry;
