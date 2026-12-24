import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-0133-crm-ticket-lead-add-to-list',
  date: '2026-12-24',
  title: {
    en: 'CRM: add tickets and leads to a list from their table',
    es: 'CRM: agregar tickets y leads a una lista desde su tabla',
    pt: 'CRM: adicionar tickets e leads a uma lista pela tabela',
  },
  items: [
    {
      product: 'crm',
      en: 'The Tickets and Leads tables have a checkbox on each row and one in the header for the whole page, as in HubSpot. With rows picked, the bar at the bottom offers Add to list with your static lists of that object. The checkboxes show up once you have a static list of tickets or leads.',
      es: 'Las tablas de Tickets y de Leads tienen una casilla en cada fila y otra en la cabecera para toda la página, como en HubSpot. Con filas elegidas, la barra de abajo ofrece Agregar a lista con tus listas estáticas de ese objeto. Las casillas aparecen cuando tenés una lista estática de tickets o de leads.',
      pt: 'As tabelas de Tickets e de Leads têm uma caixa de seleção em cada linha e outra no cabeçalho para a página inteira, como no HubSpot. Com linhas escolhidas, a barra de baixo oferece Adicionar à lista com as suas listas estáticas desse objeto. As caixas aparecem quando você tem uma lista estática de tickets ou de leads.',
    },
  ],
} satisfies ChangelogEntry;
