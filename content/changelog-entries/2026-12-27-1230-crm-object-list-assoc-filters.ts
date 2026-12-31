import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1230-crm-object-list-assoc-filters',
  date: '2026-12-27',
  title: {
    en: 'CRM: filter custom object records by their associated records',
    es: 'CRM: filtrar los registros de objetos propios por sus asociados',
    pt: 'CRM: filtrar os registros de objetos próprios pelos seus associados',
  },
  items: [
    {
      product: 'crm',
      en: 'The advanced filters of a custom object list now include its associations, like in HubSpot: the name, owner and number of associated contacts, companies, deals, leads and tickets, and the name and number of associated records of any custom object. Only the associated records you can see count.',
      es: 'Los filtros avanzados del listado de un objeto propio ahora incluyen sus asociaciones, como en HubSpot: el nombre, el owner y la cantidad de contactos, empresas, deals, leads y tickets asociados, y el nombre y la cantidad de registros asociados de cualquier objeto propio. Solo cuentan los asociados que ves.',
      pt: 'Os filtros avançados da listagem de um objeto próprio agora incluem suas associações, como no HubSpot: o nome, o responsável e a quantidade de contatos, empresas, negócios, leads e tickets associados, e o nome e a quantidade de registros associados de qualquer objeto próprio. Só contam os associados que você vê.',
    },
  ],
} satisfies ChangelogEntry;
