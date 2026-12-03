import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-track-insights-scatter',
  date: '2026-11-30',
  title: {
    en: 'Track: a dot per issue in time Insights',
    es: 'Track: un punto por issue en los Insights de tiempo',
    pt: 'Track: um ponto por issue nos Insights de tempo',
  },
  items: [
    {
      product: 'track',
      en: 'Cycle time, lead time, issue age, time in status and triage time now also show a scatterplot, as in Linear: one dot per issue on the date it closed (or was created, or changed status), with the median as a dashed line. Hover a dot to see the issue and click it to open it, so the slow ones are easy to find.',
      es: 'Cycle time, lead time, antigüedad, tiempo en el estado y tiempo en triage ahora también se ven en un scatter, como en Linear: un punto por issue en la fecha en que se cerró (o se creó, o cambió de estado), con la mediana como línea punteada. Pasando sobre un punto se ve el issue y con un clic se abre, así los lentos se encuentran rápido.',
      pt: 'Cycle time, lead time, idade, tempo no status e tempo na triagem agora também aparecem em um scatter, como no Linear: um ponto por issue na data em que foi fechado (ou criado, ou mudou de status), com a mediana como linha tracejada. Passando sobre um ponto você vê o issue e com um clique ele abre, assim os lentos aparecem rápido.',
    },
  ],
} satisfies ChangelogEntry;
