import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-2327-crm-tickets-leads-select-view',
  date: '2026-12-30',
  title: {
    en: 'CRM: select every ticket or lead in the view and add them to a list',
    es: 'CRM: elegir todos los tickets o leads de la vista y agregarlos a una lista',
    pt: 'CRM: selecionar todos os tickets ou leads da visualização e adicioná-los a uma lista',
  },
  items: [
    {
      product: 'crm',
      en: 'In the Tickets and Leads tables, after you select the whole page, a notice offers to select every record that matches the view, beyond the 25 on screen, like HubSpot. Add to list then adds all of them (up to 1,000 at a time), with the filters, search and saved view you see, and only the records you can see. Changing the filter or unticking a row goes back to the rows on the page.',
      es: 'En las tablas de Tickets y de Leads, después de elegir toda la página, un aviso ofrece elegir todos los registros que coinciden con la vista, más allá de los 25 de la pantalla, como en HubSpot. Agregar a lista los suma a todos (hasta 1.000 por vez), con los filtros, la búsqueda y la vista guardada que se ven, y solo los registros que ves. Cambiar el filtro o destildar una fila vuelve a las filas de la página.',
      pt: 'Nas tabelas de Tickets e de Leads, depois de selecionar a página inteira, um aviso oferece selecionar todos os registros que correspondem à visualização, além dos 25 da tela, como no HubSpot. Adicionar à lista adiciona todos (até 1.000 por vez), com os filtros, a busca e a visualização salva que aparecem, e só os registros que você vê. Mudar o filtro ou desmarcar uma linha volta para as linhas da página.',
    },
  ],
} satisfies ChangelogEntry;
