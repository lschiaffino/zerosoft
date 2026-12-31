import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-crm-object-label-filters',
  date: '2026-12-28',
  title: {
    en: 'CRM: filter by the association labels of custom objects',
    es: 'CRM: filtrar por las etiquetas de asociación de los objetos propios',
    pt: 'CRM: filtrar pelos rótulos de associação dos objetos próprios',
  },
  items: [
    {
      product: 'crm',
      en: 'The advanced filters of contacts, companies and deals now filter by the labels of their links with custom object records, for example the contacts that are the Driver of a vehicle. The list of each custom object filters its records by the labels of their links with contacts, companies, deals, leads, tickets and records of other objects. It works in saved views, export and the API too.',
      es: 'Los filtros avanzados de contactos, empresas y deals ahora filtran por las etiquetas de sus vínculos con registros de objetos propios, por ejemplo los contactos que son Conductor de un vehículo. El listado de cada objeto propio filtra sus registros por las etiquetas de sus vínculos con contactos, empresas, deals, leads, tickets y registros de otros objetos. También vale en vistas guardadas, export y la API.',
      pt: 'Os filtros avançados de contatos, empresas e negócios agora filtram pelos rótulos dos vínculos com registros de objetos próprios, por exemplo os contatos que são Motorista de um veículo. A listagem de cada objeto próprio filtra seus registros pelos rótulos dos vínculos com contatos, empresas, negócios, leads, tickets e registros de outros objetos. Também funciona em visualizações salvas, exportação e na API.',
    },
  ],
} satisfies ChangelogEntry;
