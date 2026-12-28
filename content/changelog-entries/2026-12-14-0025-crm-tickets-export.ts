import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0025-crm-tickets-export',
  date: '2026-12-14',
  title: {
    en: 'CRM Tickets: export to CSV and Excel',
    es: 'Tickets del CRM: export a CSV y Excel',
    pt: 'Tickets do CRM: exportação para CSV e Excel',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM › Tickets has Export view: download the tickets of the open view as CSV or Excel, with its filters, sort and the columns of the table in their order. Settings › Import and export also exports every ticket. Stage, status, priority, source, owner, contact, company, deal and dates come as names and readable dates. Only admins and people with the CRM export permission can export, and the file only has the tickets, records and properties that person can see.',
      es: 'CRM › Tickets tiene Exportar la vista: baja los tickets de la vista abierta en CSV o Excel, con sus filtros, su orden y las columnas de la tabla en su orden. Ajustes › Importar y exportar también exporta todos los tickets. Etapa, estado, prioridad, fuente, owner, contacto, empresa, deal y fechas salen con nombres y fechas legibles. Solo exportan los admins y quienes tienen el permiso de exportar del CRM, y el archivo trae solo los tickets, registros y propiedades que esa persona ve.',
      pt: 'CRM › Tickets tem Exportar a visualização: baixa os tickets da visualização aberta em CSV ou Excel, com seus filtros, sua ordem e as colunas da tabela na ordem delas. Configurações › Importar e exportar também exporta todos os tickets. Etapa, status, prioridade, origem, responsável, contato, empresa, negócio e datas saem com nomes e datas legíveis. Só exportam os admins e quem tem a permissão de exportar do CRM, e o arquivo traz só os tickets, registros e propriedades que essa pessoa vê.',
    },
  ],
} satisfies ChangelogEntry;
