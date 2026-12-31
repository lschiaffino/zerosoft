import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-crm-deals-table-totals',
  date: '2026-12-28',
  title: {
    en: 'CRM: totals above the deals table',
    es: 'CRM: totales arriba de la tabla de deals',
    pt: 'CRM: totais acima da tabela de negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'The deals table now shows, above the rows, how many deals match the view, their total amount, the amount weighted by each stage probability and the amount already won. The totals count every page, not only the one on screen, use the base currency and follow your search and filters. Before, only the board had totals.',
      es: 'La tabla de deals ahora muestra, arriba de las filas, cuántos deals cumplen la vista, su monto total, el monto ponderado por la probabilidad de cada etapa y lo que ya está ganado. Los totales cuentan todas las páginas, no solo la que ves, usan la moneda base y siguen tu búsqueda y tus filtros. Antes solo el tablero tenía totales.',
      pt: 'A tabela de negócios agora mostra, acima das linhas, quantos negócios atendem à visualização, o valor total, o valor ponderado pela probabilidade de cada etapa e o valor já ganho. Os totais contam todas as páginas, não só a que está na tela, usam a moeda base e seguem sua busca e seus filtros. Antes só o quadro tinha totais.',
    },
  ],
} satisfies ChangelogEntry;
