import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-0610-crm-export-tickets-meetings-mail',
  date: '2026-12-19',
  title: {
    en: 'CRM: large ticket and meeting views by email',
    es: 'CRM: vistas grandes de tickets y reuniones por mail',
    pt: 'CRM: visualizações grandes de tickets e reuniões por email',
  },
  items: [
    {
      product: 'crm',
      en: 'Export view on the ticket and meeting lists downloads up to 10,000 rows as before, and when the view has more, the notice now offers to email the whole view (up to 100,000 rows), like contacts, companies, deals, leads and custom objects. Tickets keep the filters and the table columns in their order; meetings come as CSV. The file stays in CRM › Exports for 7 days, downloadable only by the person who asked.',
      es: 'Exportar la vista en los listados de tickets y de reuniones baja hasta 10.000 filas como antes, y si la vista tiene más, el aviso ahora ofrece mandar la vista entera por mail (hasta 100.000 filas), como en contactos, empresas, deals, leads y objetos propios. Los tickets salen con los filtros y las columnas de la tabla en su orden; las reuniones, en CSV. El archivo queda 7 días en CRM › Exports y solo lo baja quien lo pidió.',
      pt: 'Exportar visualização nas listas de tickets e de reuniões baixa até 10.000 linhas como antes, e se a visualização tem mais, o aviso agora oferece enviar a visualização inteira por email (até 100.000 linhas), como em contatos, empresas, negócios, leads e objetos personalizados. Os tickets saem com os filtros e as colunas da tabela na mesma ordem; as reuniões, em CSV. O arquivo fica 7 dias em CRM › Exportações e só quem pediu pode baixar.',
    },
  ],
} satisfies ChangelogEntry;
