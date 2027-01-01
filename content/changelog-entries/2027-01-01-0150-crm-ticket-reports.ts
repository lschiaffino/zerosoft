import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-crm-ticket-reports',
  date: '2027-01-01',
  title: {
    en: 'CRM: reports on tickets',
    es: 'CRM: reportes de tickets',
    pt: 'CRM: relatórios de tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'The custom report builder has a new source, Tickets, like the help desk reports in HubSpot. Group, filter and chart tickets by pipeline, stage, priority, source, owner, open or closed, create date, close date and their custom properties, and measure the hours to first response and to close (average, minimum, maximum or sum). Add the ticket contacts, its primary company or its deal to break the numbers down by them. Clicking a bar, slice or number lists the tickets behind it, and each one opens its page. Ticket reports go on dashboards like any other report.',
      es: 'El constructor de reportes tiene una fuente nueva, Tickets, como los reportes de help desk de HubSpot. Agrupá, filtrá y graficá tickets por pipeline, etapa, prioridad, origen, responsable, abierto o cerrado, fecha de creación, fecha de cierre y sus propiedades propias, y medí las horas hasta la primera respuesta y hasta el cierre (promedio, mínimo, máximo o suma). Sumá los contactos del ticket, su empresa principal o su deal para abrir los números por ellos. Un clic en una barra, porción o número lista los tickets que la forman, y cada uno abre su ficha. Los reportes de tickets van a los dashboards como cualquier otro reporte.',
      pt: 'O construtor de relatórios tem uma origem nova, Tickets, como os relatórios de help desk do HubSpot. Agrupe, filtre e monte gráficos de tickets por pipeline, etapa, prioridade, origem, responsável, aberto ou fechado, data de criação, data de fechamento e suas propriedades próprias, e meça as horas até a primeira resposta e até o fechamento (média, mínimo, máximo ou soma). Adicione os contatos do ticket, a empresa principal ou o negócio para abrir os números por eles. Um clique numa barra, fatia ou número lista os tickets por trás dela, e cada um abre a sua página. Os relatórios de tickets vão para os dashboards como qualquer outro relatório.',
    },
  ],
} satisfies ChangelogEntry;
