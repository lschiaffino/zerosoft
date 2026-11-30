import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1146-crm-report-builder-drill',
  date: '2026-11-29',
  title: {
    en: 'CRM: see the records behind a custom report, and its data table',
    es: 'CRM: ver los registros detrás de un reporte propio, y su tabla de datos',
    pt: 'CRM: ver os registros por trás de um relatório próprio, e sua tabela de dados',
  },
  items: [
    {
      product: 'crm',
      en: 'In the custom report builder, click a bar, slice, row or number to list the records behind it and open each one in the preview. When the report uses an associated object, switch the list to it, for example from the deals in a bar to their companies. Data table shows the numbers under the chart.',
      es: 'En el constructor de reportes propios, un clic en una barra, porción, fila o número lista los registros que la forman y abre cada uno en la vista previa. Si el reporte usa un objeto asociado, la lista puede pasar a ese objeto, por ejemplo de los deals de una barra a sus empresas. Tabla de datos muestra los números debajo del gráfico.',
      pt: 'No construtor de relatórios próprios, um clique numa barra, fatia, linha ou número lista os registros por trás dela e abre cada um na prévia. Se o relatório usa um objeto associado, a lista pode passar para ele, por exemplo dos negócios de uma barra para as empresas. Tabela de dados mostra os números abaixo do gráfico.',
    },
  ],
} satisfies ChangelogEntry;
