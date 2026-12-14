import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0546-crm-ticket-pipelines',
  date: '2026-12-14',
  title: {
    en: 'CRM Tickets: more than one pipeline',
    es: 'Tickets del CRM: más de un pipeline',
    pt: 'Tickets do CRM: mais de um pipeline',
  },
  items: [
    {
      product: 'crm',
      en: 'Tickets can now live in several pipelines, as in HubSpot. In Settings › Sales, admins add a pipeline (it starts with the usual stages), rename it, edit its stages and delete it once it has no tickets. The tickets board and table have a pipeline menu next to the view switch (the table can also show all pipelines), saved views remember the pipeline, a new ticket goes to the pipeline you are looking at, and the ticket page and preview have a Pipeline property: changing it moves the ticket to the first open stage of the other pipeline. Exports include a Pipeline column, and the CSV import matches the Pipeline column of a HubSpot export by name.',
      es: 'Los tickets ahora pueden estar en varios pipelines, como en HubSpot. En Ajustes › Ventas, los admins agregan un pipeline (arranca con las etapas de siempre), lo renombran, editan sus etapas y lo borran cuando no tiene tickets. El tablero y la tabla de tickets tienen un menú de pipeline al lado del cambio de vista (la tabla también puede mostrar todos), las vistas guardadas recuerdan el pipeline, un ticket nuevo va al pipeline que estás mirando, y la ficha y la vista previa tienen la propiedad Pipeline: cambiarla lleva el ticket a la primera etapa abierta del otro pipeline. Los exports traen una columna Pipeline y el import de CSV busca por nombre la columna Pipeline del export de HubSpot.',
      pt: 'Os tickets agora podem ficar em vários pipelines, como no HubSpot. Em Configurações › Vendas, os admins adicionam um pipeline (ele começa com as etapas de sempre), renomeiam, editam suas etapas e excluem quando não tem tickets. O quadro e a tabela de tickets têm um menu de pipeline ao lado da troca de visualização (a tabela também pode mostrar todos), as visualizações salvas lembram o pipeline, um ticket novo vai para o pipeline que você está vendo, e a página e a pré-visualização do ticket têm a propriedade Pipeline: mudá-la leva o ticket para a primeira etapa aberta do outro pipeline. As exportações trazem uma coluna Pipeline e a importação de CSV busca pelo nome a coluna Pipeline da exportação do HubSpot.',
    },
  ],
} satisfies ChangelogEntry;
