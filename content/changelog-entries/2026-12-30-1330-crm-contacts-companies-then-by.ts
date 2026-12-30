import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-crm-contacts-companies-then-by',
  date: '2026-12-30',
  title: {
    en: 'CRM: Then by in the contacts and companies tables too',
    es: 'CRM: Después por también en las tablas de contactos y empresas',
    pt: 'CRM: Depois por também nas tabelas de contatos e empresas',
  },
  items: [
    {
      product: 'crm',
      en: 'The Then by menu from the deals table is now in contacts and companies. Sort contacts by Owner and then by Name, or companies by a custom property and then by Last activity. It stays in the link and is saved with the view. Export view and Select all matching now keep the same order as the table, in deals too.',
      es: 'El menú Después por de la tabla de deals ahora también está en contactos y empresas. Ordená los contactos por Responsable y después por Nombre, o las empresas por una propiedad personalizada y después por Última actividad. Queda en el link y se guarda con la vista. Exportar la vista y Seleccionar todos los que coinciden ahora respetan el mismo orden que la tabla, también en deals.',
      pt: 'O menu Depois por da tabela de negócios agora também está em contatos e empresas. Ordene os contatos por Responsável e depois por Nome, ou as empresas por uma propriedade personalizada e depois por Última atividade. Ele fica no link e é salvo com a visualização. Exportar a visualização e Selecionar todos os que correspondem agora mantêm a mesma ordem da tabela, inclusive em negócios.',
    },
  ],
} satisfies ChangelogEntry;
