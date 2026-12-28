import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-crm-pipeline-access',
  date: '2026-12-07',
  title: {
    en: 'CRM: limit a pipeline to some people or teams',
    es: 'CRM: limitar un pipeline a algunas personas o equipos',
    pt: 'CRM: limitar um pipeline a algumas pessoas ou equipes',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM Settings › Sales › Pipeline rules, owners and admins can now choose who sees each deal pipeline: everyone, or only chosen people and sales teams. Everyone else does not see the pipeline or its deals anywhere: the pipeline picker, the board, the table, record pages, associations, search, reports, dashboards, forecast, quotas, the trash, the assistant and the API. They also cannot create, convert or move deals into it. Owners and admins always see every pipeline, and deals already in a limited pipeline stay as they are.',
      es: 'En Ajustes del CRM › Ventas › Reglas de pipeline, owners y admins ahora eligen quién ve cada pipeline de deals: todos, o solo las personas y equipos de venta elegidos. Los demás no ven el pipeline ni sus deals en ningún lado: el selector de pipelines, el board, la tabla, las fichas, las asociaciones, la búsqueda, los reportes, los dashboards, el forecast, las cuotas, la papelera, el asistente y la API. Tampoco pueden crear, convertir ni mover deals ahí. Owners y admins siempre ven todos los pipelines, y los deals que ya estaban en un pipeline limitado quedan como están.',
      pt: 'Em Configurações do CRM › Vendas › Regras de pipeline, owners e admins agora escolhem quem vê cada pipeline de negócios: todos, ou só as pessoas e equipes de vendas escolhidas. Os demais não veem o pipeline nem seus negócios em lugar nenhum: o seletor de pipelines, o quadro, a tabela, as páginas dos registros, as associações, a busca, os relatórios, os dashboards, o forecast, as cotas, a lixeira, o assistente e a API. Também não podem criar, converter nem mover negócios para ele. Owners e admins sempre veem todos os pipelines, e os negócios que já estavam num pipeline limitado continuam como estão.',
    },
  ],
} satisfies ChangelogEntry;
