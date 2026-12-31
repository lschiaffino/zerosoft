import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1415-crm-filter-associated-tickets',
  date: '2026-12-26',
  title: {
    en: 'CRM: filter contacts, companies and deals by their tickets',
    es: 'CRM: filtrar contactos, empresas y deals por sus tickets',
    pt: 'CRM: filtrar contatos, empresas e negócios pelos seus tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'The advanced filters of contacts, companies and deals have a group for associated tickets, like in HubSpot: name, pipeline, stage, open or closed, priority, source, owner, created and closed dates, the custom properties of tickets you can see, and the number of tickets. A contact or company counts every ticket it is on, not only those where it is the main one. It also works with "All associated records", in saved views, export, select all and the API.',
      es: 'Los filtros avanzados de contactos, empresas y deals tienen un grupo para los tickets asociados, como en HubSpot: nombre, pipeline, etapa, abierto o cerrado, prioridad, origen, owner, fechas de creación y cierre, las propiedades propias de tickets que ves y la cantidad de tickets. Un contacto o una empresa cuenta todos los tickets donde está, no solo los que lo tienen como principal. También funciona con "Todos los registros asociados", en vistas guardadas, export, seleccionar todos y la API.',
      pt: 'Os filtros avançados de contatos, empresas e negócios têm um grupo para os tickets associados, como no HubSpot: nome, pipeline, etapa, aberto ou fechado, prioridade, origem, responsável, datas de criação e fechamento, as propriedades próprias de tickets que você vê e a quantidade de tickets. Um contato ou empresa conta todos os tickets em que está, não só os que o têm como principal. Também funciona com "Todos os registros associados", em visualizações salvas, exportação, selecionar todos e na API.',
    },
  ],
} satisfies ChangelogEntry;
