import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-crm-time-in-stage-sort-filter',
  date: '2027-01-01',
  title: {
    en: 'CRM: sort and filter deals by time in stage',
    es: 'CRM: ordená y filtrá deals por tiempo en la etapa',
    pt: 'CRM: ordene e filtre negócios por tempo na etapa',
  },
  items: [
    {
      product: 'crm',
      en: 'To find deals that have sat still for too long, sort the deals table by Time in stage, from the column menu or from Sort by (longest or shortest first), and use it as a tie-breaker in Then by. Filters has a new Time in stage (days) property, so "more than 14 days" works in the table, on the board and in saved views. Won and lost deals go last and never match the filter.',
      es: 'Para encontrar los deals que llevan demasiado tiempo parados, ordená la tabla de deals por Tiempo en la etapa, desde el menú de la columna o desde Ordenar por (el más largo o el más corto primero), y usalo para desempatar en Después por. Filtros tiene una propiedad nueva, Tiempo en la etapa (días), así que "más de 14 días" anda en la tabla, en el board y en las vistas guardadas. Los deals ganados y perdidos van al final y nunca entran en el filtro.',
      pt: 'Para encontrar os negócios parados há tempo demais, ordene a tabela de negócios por Tempo na etapa, pelo menu da coluna ou por Ordenar por (o mais longo ou o mais curto primeiro), e use-o para desempatar em Depois por. Filtros tem uma propriedade nova, Tempo na etapa (dias), então "mais de 14 dias" funciona na tabela, no quadro e nas visualizações salvas. Negócios ganhos e perdidos vão para o final e nunca entram no filtro.',
    },
  ],
} satisfies ChangelogEntry;
