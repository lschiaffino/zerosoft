import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1439-crm-company-deal-lists',
  date: '2026-12-15',
  title: {
    en: 'CRM: lists of companies and deals',
    es: 'CRM: listas de empresas y de deals',
    pt: 'CRM: listas de empresas e de negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'A new list can hold contacts, companies or deals. Static lists of companies and deals take records from their table with Add to list or from the list page, and dynamic ones fill themselves from the properties, custom properties, tags and activity dates of that object, matching all rules or any. The companies and deals tables also filter by Member of list, and the Lists page shows the object of each list.',
      es: 'Una lista nueva puede ser de contactos, de empresas o de deals. Las estáticas de empresas y deals suman registros desde su tabla con Agregar a lista o desde la página de la lista, y las dinámicas se llenan solas con las propiedades, los campos propios, los tags y las fechas de actividad de ese objeto, cumpliendo todas las reglas o cualquiera. Las tablas de empresas y deals también filtran por Miembro de la lista, y la página de Listas muestra el objeto de cada una.',
      pt: 'Uma lista nova pode ser de contatos, de empresas ou de negócios. As estáticas de empresas e negócios recebem registros da sua tabela com Adicionar à lista ou da página da lista, e as dinâmicas se preenchem sozinhas com as propriedades, os campos próprios, as tags e as datas de atividade desse objeto, cumprindo todas as regras ou qualquer uma. As tabelas de empresas e negócios também filtram por Membro da lista, e a página de Listas mostra o objeto de cada uma.',
    },
  ],
} satisfies ChangelogEntry;
