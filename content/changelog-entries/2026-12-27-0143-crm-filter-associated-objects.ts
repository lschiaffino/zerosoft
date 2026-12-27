import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0143-crm-filter-associated-objects',
  date: '2026-12-27',
  title: {
    en: 'CRM: filter contacts, companies and deals by their custom object records',
    es: 'CRM: filtrar contactos, empresas y deals por sus registros de objetos propios',
    pt: 'CRM: filtrar contatos, empresas e negócios pelos seus registros de objetos próprios',
  },
  items: [
    {
      product: 'crm',
      en: 'The advanced filters of contacts, companies and deals have a group for each custom object, like in HubSpot: the name, owner, created and updated dates of the associated records, the properties of that object you can see, and how many records are associated. It works with "All associated records", in saved views, export, select all and the API, and only counts the records you can see.',
      es: 'Los filtros avanzados de contactos, empresas y deals tienen un grupo por cada objeto propio, como en HubSpot: el nombre, el owner y las fechas de creación y actualización de los registros asociados, las propiedades de ese objeto que ves y cuántos registros hay asociados. Funciona con "Todos los registros asociados", en vistas guardadas, export, seleccionar todos y la API, y solo cuenta los registros que ves.',
      pt: 'Os filtros avançados de contatos, empresas e negócios têm um grupo para cada objeto próprio, como no HubSpot: o nome, o responsável e as datas de criação e atualização dos registros associados, as propriedades desse objeto que você vê e quantos registros estão associados. Funciona com "Todos os registros associados", em visualizações salvas, exportação, selecionar todos e na API, e só conta os registros que você vê.',
    },
  ],
} satisfies ChangelogEntry;
