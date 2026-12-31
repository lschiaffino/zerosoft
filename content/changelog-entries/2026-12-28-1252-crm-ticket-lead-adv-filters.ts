import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1252-crm-ticket-lead-adv-filters',
  date: '2026-12-28',
  title: {
    en: 'CRM: advanced filters and saved views for tickets and leads',
    es: 'CRM: filtros avanzados y vistas guardadas en tickets y leads',
    pt: 'CRM: filtros avançados e visualizações salvas em tickets e leads',
  },
  items: [
    {
      product: 'crm',
      en: 'The ticket and lead lists have the same Advanced filters panel as contacts, companies and deals: filter groups joined with OR on their own properties, their custom properties and the properties of their associated contact, company, deal and custom object records. The filter works on the table and the board, shows as chips and goes into Export view. Leads also get saved views, with All leads, My open leads and Open leads to start, and tickets save the advanced filter with the view.',
      es: 'Los listados de tickets y de leads tienen el mismo panel de Filtros avanzados que contactos, empresas y deals: grupos de filtros unidos con O sobre sus propiedades, sus propiedades propias y las de su contacto, empresa, deal y registros de objetos propios asociados. El filtro vale en la tabla y en el tablero, se ve como chips y entra en Exportar la vista. Los leads también suman vistas guardadas, con Todos los leads, Mis leads abiertos y Leads abiertos para empezar, y los tickets guardan el filtro avanzado con la vista.',
      pt: 'As listagens de tickets e de leads têm o mesmo painel de Filtros avançados que contatos, empresas e negócios: grupos de filtros unidos com OU sobre suas propriedades, suas propriedades próprias e as do contato, empresa, negócio e registros de objetos próprios associados. O filtro vale na tabela e no quadro, aparece como chips e entra em Exportar visualização. Os leads também ganham visualizações salvas, com Todos os leads, Meus leads abertos e Leads abertos para começar, e os tickets salvam o filtro avançado com a visualização.',
    },
  ],
} satisfies ChangelogEntry;
