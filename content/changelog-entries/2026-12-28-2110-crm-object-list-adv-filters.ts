import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-2110-crm-object-list-adv-filters',
  date: '2026-12-28',
  title: {
    en: 'CRM: advanced filters for custom object lists, and filters in the leads and records API',
    es: 'CRM: filtros avanzados en los listados de objetos propios, y filtros en la API de leads y registros',
    pt: 'CRM: filtros avançados nas listagens de objetos próprios, e filtros na API de leads e registros',
  },
  items: [
    {
      product: 'crm',
      en: 'The list of each custom object has the same Advanced filters panel as contacts, companies, deals, tickets and leads: filter groups joined with OR, its own properties (including Last modified date and Me as owner), and every property of its associated contacts, companies, deals, leads, tickets and other custom object records, their custom properties too. Each associated property can match any associated record or All associated records. The filter shows as chips and goes into Export view, and links saved with the old filter still open.',
      es: 'El listado de cada objeto propio tiene el mismo panel de Filtros avanzados que contactos, empresas, deals, tickets y leads: grupos de filtros unidos con O, sus propiedades (también la fecha de última modificación y Yo como owner) y todas las propiedades de sus contactos, empresas, deals, leads, tickets y registros de otros objetos propios asociados, también sus propiedades propias. Cada propiedad de un asociado puede cumplirse en alguno o en Todos los registros asociados. El filtro se ve como chips y entra en Exportar la vista, y los links guardados con el filtro de antes siguen abriendo.',
      pt: 'A listagem de cada objeto próprio tem o mesmo painel de Filtros avançados que contatos, empresas, negócios, tickets e leads: grupos de filtros unidos com OU, suas propriedades (também a data da última modificação e Eu como responsável) e todas as propriedades dos contatos, empresas, negócios, leads, tickets e registros de outros objetos próprios associados, também suas propriedades próprias. Cada propriedade de um associado pode valer para algum ou para Todos os registros associados. O filtro aparece como chips e entra em Exportar visualização, e os links salvos com o filtro anterior continuam abrindo.',
    },
    {
      product: 'crm',
      en: 'API v1: GET /api/v1/crm/leads and GET /api/v1/crm/objects/{slug}/records take the same filters parameter as contacts, companies and deals, with groups, associated records and All associated records, and answer 400 invalid_filter when a property or operator does not exist.',
      es: 'API v1: GET /api/v1/crm/leads y GET /api/v1/crm/objects/{slug}/records aceptan el mismo parámetro filters que contactos, empresas y deals, con grupos, registros asociados y Todos los registros asociados, y responden 400 invalid_filter cuando una propiedad u operador no existe.',
      pt: 'API v1: GET /api/v1/crm/leads e GET /api/v1/crm/objects/{slug}/records aceitam o mesmo parâmetro filters que contatos, empresas e negócios, com grupos, registros associados e Todos os registros associados, e respondem 400 invalid_filter quando uma propriedade ou operador não existe.',
    },
  ],
} satisfies ChangelogEntry;
