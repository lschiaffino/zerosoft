import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0311-crm-assoc-label-filter',
  date: '2026-12-26',
  title: {
    en: 'CRM: filter and export by association label',
    es: 'CRM: filtrar y exportar por etiqueta de asociación',
    pt: 'CRM: filtrar e exportar por rótulo de associação',
  },
  items: [
    {
      product: 'crm',
      en: 'The advanced filters of contacts, companies and deals have an "Association label" property for each associated object, like in HubSpot: the contacts that are the billing contact of a company, or the deals whose contact is the champion. It works with "is any of", "is none of", "is known" and "is unknown", in saved views, "Export view", select all and the API. The full export has a column per associated object with each record and its labels.',
      es: 'Los filtros avanzados de contactos, empresas y deals tienen una propiedad "Etiqueta de asociación" por cada objeto asociado, como en HubSpot: los contactos que son el contacto de facturación de una empresa, o los deals cuyo contacto es el champion. Funciona con "es alguno de", "no es ninguno de", "tiene valor" y "no tiene valor", en vistas guardadas, "Exportar la vista", seleccionar todos y la API. El export completo tiene una columna por objeto asociado con cada registro y sus etiquetas.',
      pt: 'Os filtros avançados de contatos, empresas e negócios têm uma propriedade "Rótulo de associação" para cada objeto associado, como no HubSpot: os contatos que são o contato de cobrança de uma empresa, ou os negócios cujo contato é o champion. Funciona com "é algum de", "não é nenhum de", "tem valor" e "não tem valor", em visualizações salvas, "Exportar visualização", selecionar todos e na API. A exportação completa tem uma coluna por objeto associado com cada registro e seus rótulos.',
    },
  ],
} satisfies ChangelogEntry;
