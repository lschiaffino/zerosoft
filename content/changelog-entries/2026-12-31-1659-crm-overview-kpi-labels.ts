import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-crm-overview-kpi-labels',
  date: '2026-12-31',
  title: {
    en: 'CRM: Overview cards line up',
    es: 'CRM: las tarjetas del Resumen quedan alineadas',
    pt: 'CRM: os cartões da Visão geral ficam alinhados',
  },
  items: [
    {
      product: 'crm',
      en: 'On the CRM Overview, the cards with an amount (Open pipeline, Weighted forecast) had their label a few pixels higher than the cards with a count next to them. Now every number sits on the same line in a row and every label starts at the same height, on a computer and on a phone, even when a label takes two lines.',
      es: 'En el Resumen del CRM, las tarjetas con un monto (Pipeline abierto, Forecast ponderado) tenían la etiqueta unos píxeles más arriba que las tarjetas con un conteo al lado. Ahora en cada fila los números quedan en la misma línea y las etiquetas empiezan a la misma altura, en la compu y en el teléfono, aunque una etiqueta ocupe dos líneas.',
      pt: 'Na Visão geral do CRM, os cartões com um valor (Pipeline aberto, Previsão ponderada) tinham o rótulo alguns pixels acima dos cartões com uma contagem ao lado. Agora, em cada linha, os números ficam na mesma linha e os rótulos começam na mesma altura, no computador e no celular, mesmo quando um rótulo ocupa duas linhas.',
    },
  ],
} satisfies ChangelogEntry;
