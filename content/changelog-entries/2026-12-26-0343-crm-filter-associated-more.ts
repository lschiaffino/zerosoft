import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0343-crm-filter-associated-more',
  date: '2026-12-26',
  title: {
    en: 'CRM: filter by every associated record, by how many there are, and by their custom properties',
    es: 'CRM: filtrar por todos los asociados, por cuántos hay y por sus propiedades propias',
    pt: 'CRM: filtrar por todos os associados, por quantos há e por suas propriedades próprias',
  },
  items: [
    {
      product: 'crm',
      en: 'In the advanced filters of contacts, companies and deals, a rule on an associated record can ask that all associated records meet it, like in HubSpot: the companies whose deals are all above an amount. Each associated object also offers its custom properties and the number of associated records, and leads are a new associated object (the leads of a contact or company, and the lead a deal came from).',
      es: 'En los filtros avanzados de contactos, empresas y deals, una regla sobre un registro asociado puede pedir que la cumplan todos los asociados, como en HubSpot: las empresas cuyos deals superan todos un monto. Cada objeto asociado ofrece también sus propiedades propias y la cantidad de asociados, y los leads son un objeto asociado nuevo (los leads de un contacto o una empresa, y el lead del que salió un deal).',
      pt: 'Nos filtros avançados de contatos, empresas e negócios, uma regra sobre um registro associado pode pedir que todos os associados a cumpram, como no HubSpot: as empresas cujos negócios superam todos um valor. Cada objeto associado também oferece suas propriedades próprias e a quantidade de associados, e os leads são um novo objeto associado (os leads de um contato ou empresa, e o lead do qual saiu um negócio).',
    },
  ],
} satisfies ChangelogEntry;
