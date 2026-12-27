import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0505-crm-audit-log',
  date: '2026-12-16',
  title: {
    en: 'CRM: an audit log of exports, imports, bulk deletes and settings changes',
    es: 'CRM: un registro de auditoría de exports, imports, borrados masivos y cambios de ajustes',
    pt: 'CRM: um registro de auditoria de exportações, importações, exclusões em massa e mudanças de configuração',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins now have CRM › Audit log, linked from Settings › Access, like the audit logs in HubSpot. It lists who exported records (from Settings, a view or a selection, and views sent by email), who imported a file or started an import from HubSpot or Pipedrive, who undid an import, who deleted records in bulk or emptied the recycle bin, and who changed pipelines, properties, sales teams, record visibility, property permissions, general CRM settings or the HubSpot sync, with the date, the number of records and the details. You can filter by category, person and dates, page back through older events and download what you filtered as CSV. Events are kept for a year and never include the contents of the records.',
      es: 'Los admins ahora tienen CRM › Registro de auditoría, con un link desde Ajustes › Acceso, como los audit logs de HubSpot. Muestra quién exportó registros (desde Ajustes, una vista o una selección, y las vistas que pidió por mail), quién importó un archivo o arrancó un import desde HubSpot o Pipedrive, quién deshizo un import, quién borró registros en masa o vació la papelera, y quién cambió pipelines, propiedades, equipos de ventas, la visibilidad de registros, los permisos de propiedades, los ajustes generales del CRM o el sync con HubSpot, con la fecha, la cantidad de registros y el detalle. Se puede filtrar por categoría, persona y fechas, ir a eventos anteriores y bajar lo filtrado en CSV. Los eventos se guardan un año y nunca incluyen el contenido de los registros.',
      pt: 'Os admins agora têm CRM › Registro de auditoria, com um link em Configurações › Acesso, como os audit logs do HubSpot. Ele mostra quem exportou registros (em Configurações, uma visualização ou uma seleção, e as visualizações pedidas por email), quem importou um arquivo ou iniciou uma importação do HubSpot ou do Pipedrive, quem desfez uma importação, quem excluiu registros em massa ou esvaziou a lixeira, e quem mudou pipelines, propriedades, equipes de vendas, a visibilidade dos registros, as permissões de propriedades, as configurações gerais do CRM ou a sincronização com o HubSpot, com a data, a quantidade de registros e os detalhes. Dá para filtrar por categoria, pessoa e datas, ver eventos anteriores e baixar o que foi filtrado em CSV. Os eventos ficam guardados por um ano e nunca incluem o conteúdo dos registros.',
    },
  ],
} satisfies ChangelogEntry;
