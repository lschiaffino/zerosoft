import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1930-crm-associated-filters',
  date: '2026-12-15',
  title: {
    en: 'CRM: filter by the properties of associated records',
    es: 'CRM: filtrar por las propiedades de los registros asociados',
    pt: 'CRM: filtrar pelas propriedades dos registros associados',
  },
  items: [
    {
      product: 'crm',
      en: 'The advanced filters of contacts, companies and deals have three new groups of properties: the associated company, contacts and deals. You can list the contacts whose company is in Logistics, the companies with an open deal over 10,000, or the deals whose contact is a CFO, and mix them with the rest of the filters. A record matches when at least one associated record you can see matches. It also works in saved views, exports, "Select all" and the API.',
      es: 'Los filtros avanzados de contactos, empresas y deals suman tres grupos de propiedades: la empresa, los contactos y los deals asociados. Podés listar los contactos cuya empresa es de Logística, las empresas con un deal abierto de más de 10.000 o los deals cuyo contacto es CFO, y combinarlos con el resto de los filtros. Un registro entra cuando al menos un asociado que podés ver cumple la regla. También funciona en las vistas guardadas, el export, "Seleccionar todos" y la API.',
      pt: 'Os filtros avançados de contatos, empresas e negócios ganham três grupos de propriedades: a empresa, os contatos e os negócios associados. Você pode listar os contatos cuja empresa é de Logística, as empresas com um negócio aberto acima de 10.000 ou os negócios cujo contato é CFO, e combiná-los com os demais filtros. Um registro entra quando pelo menos um associado que você pode ver cumpre a regra. Também funciona nas visualizações salvas, na exportação, em "Selecionar todos" e na API.',
    },
  ],
} satisfies ChangelogEntry;
