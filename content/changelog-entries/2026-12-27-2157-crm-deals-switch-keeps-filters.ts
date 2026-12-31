import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-crm-deals-switch-keeps-filters',
  date: '2026-12-27',
  title: {
    en: 'CRM: switching deals between board and table keeps your filters',
    es: 'CRM: pasar los deals de tablero a tabla mantiene tus filtros',
    pt: 'CRM: trocar os negócios entre quadro e tabela mantém seus filtros',
  },
  items: [
    {
      product: 'crm',
      en: 'In Deals, the Board and Table buttons and the pipeline menu now keep the search, filters, sort and columns you set, even if you haven\'t saved them as a view. Before, only a saved view came along and the rest was cleared. Tickets and Leads already worked this way.',
      es: 'En Deals, los botones Tablero y Tabla y el menú de pipeline ahora mantienen la búsqueda, los filtros, el orden y las columnas que pusiste, aunque no los hayas guardado como vista. Antes solo pasaba una vista guardada y lo demás se borraba. Tickets y Leads ya funcionaban así.',
      pt: 'Em Negócios, os botões Quadro e Tabela e o menu de pipeline agora mantêm a busca, os filtros, a ordem e as colunas que você definiu, mesmo sem salvar como visualização. Antes só uma visualização salva era mantida e o resto se perdia. Tickets e Leads já funcionavam assim.',
    },
  ],
} satisfies ChangelogEntry;
