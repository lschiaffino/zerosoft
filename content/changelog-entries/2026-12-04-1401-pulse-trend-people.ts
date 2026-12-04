import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1401-pulse-trend-people',
  date: '2026-12-04',
  title: {
    en: 'Pulse: see the people behind a point of a trend',
    es: 'Pulse: las personas detrás de un punto de una tendencia',
    pt: 'Pulse: as pessoas por trás de um ponto de uma tendência',
  },
  items: [
    {
      product: 'pulse',
      en: 'Click a point of a trends chart, or the total of a series in the table below it, to open the people behind it, with the ones with the most events first (up to 200). With several series, you pick which one. The list keeps the filters and breakdown of the insight, can be saved as a cohort and now downloads as CSV, also from a retention cell or a funnel step.',
      es: 'Hacé clic en un punto de un gráfico de tendencias, o en el total de una serie en la tabla de abajo, para abrir las personas detrás, primero las de más eventos (hasta 200). Con varias series, elegís cuál. La lista respeta los filtros y la apertura del insight, se guarda como cohorte y ahora se baja como CSV, también desde una celda de retención o un paso de embudo.',
      pt: 'Clique em um ponto de um gráfico de tendências, ou no total de uma série na tabela abaixo, para abrir as pessoas por trás, primeiro as com mais eventos (até 200). Com várias séries, você escolhe qual. A lista respeita os filtros e a quebra do insight, pode ser salva como coorte e agora baixa como CSV, também a partir de uma célula de retenção ou de um passo de funil.',
    },
  ],
} satisfies ChangelogEntry;
