import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-1143-crm-sales-workspace',
  date: '2026-12-16',
  title: {
    en: 'CRM: a sales workspace with the day of each rep on one page',
    es: 'CRM: un espacio de ventas con el día de cada vendedor en una página',
    pt: 'CRM: um espaço de vendas com o dia de cada vendedor numa página',
  },
  items: [
    {
      product: 'crm',
      en: 'Sales workspace, right under Overview in the CRM sidebar, is the page to start the day, like the Sales Workspace in HubSpot. It shows the meetings of today, overdue tasks and tasks due today with a button that starts the work queue, open leads ordered by last activity, and what buyers did in the last 7 days: opens and clicks of tracked emails, forms filled out and shared documents opened. Each number at the top opens its list. In a team, a manager can pick another person and see their day, always within what the manager can see. It is also in Cmd+K.',
      es: 'Espacio de ventas, debajo de Resumen en el sidebar del CRM, es la página para arrancar el día, como el Sales Workspace de HubSpot. Muestra las reuniones de hoy, las tareas vencidas y de hoy con un botón que arranca la cola de trabajo, los leads abiertos por última actividad y lo que hicieron los compradores en los últimos 7 días: aperturas y clicks de los emails con seguimiento, formularios completados y documentos compartidos que se abrieron. Cada cifra de arriba abre su lista. En un equipo, quien coordina puede elegir a otra persona y ver su día, siempre dentro de lo que puede ver. También está en Cmd+K.',
      pt: 'Espaço de vendas, logo abaixo de Visão geral na barra lateral do CRM, é a página para começar o dia, como o Sales Workspace do HubSpot. Mostra as reuniões de hoje, as tarefas atrasadas e de hoje com um botão que inicia a fila de trabalho, os leads abertos por última atividade e o que os compradores fizeram nos últimos 7 dias: aberturas e cliques dos emails com rastreamento, formulários preenchidos e documentos compartilhados abertos. Cada número no topo abre sua lista. Numa equipe, quem coordena pode escolher outra pessoa e ver o dia dela, sempre dentro do que pode ver. Também está no Cmd+K.',
    },
    {
      product: 'crm',
      en: 'Fixed: sorting the leads list by last activity showed an error instead of the list.',
      es: 'Arreglado: ordenar la lista de leads por última actividad mostraba un error en vez de la lista.',
      pt: 'Corrigido: ordenar a lista de leads por última atividade mostrava um erro em vez da lista.',
    },
  ],
} satisfies ChangelogEntry;
