import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-crm-rich-notes-all-records',
  date: '2026-12-25',
  title: {
    en: 'CRM: formatted notes on leads, tickets and custom objects',
    es: 'CRM: notas con formato en leads, tickets y objetos propios',
    pt: 'CRM: notas com formatação em leads, tickets e objetos personalizados',
  },
  items: [
    {
      product: 'crm',
      en: 'Notes on leads, tickets and custom object records now use the same editor as contacts, companies and deals: bold, italics, lists, links and @mentions. Older plain notes read the same and open in that editor when you edit them. A mention on a ticket or lead note now links to that ticket or lead.',
      es: 'Las notas en leads, tickets y registros de objetos propios ahora usan el mismo editor que contactos, empresas y deals: negrita, cursiva, listas, links y @menciones. Las notas viejas en texto plano se leen igual y se abren en ese editor al editarlas. Una mención en la nota de un ticket o de un lead ahora lleva a ese ticket o lead.',
      pt: 'As notas em leads, tickets e registros de objetos personalizados agora usam o mesmo editor de contatos, empresas e negócios: negrito, itálico, listas, links e @menções. As notas antigas em texto simples continuam iguais e abrem nesse editor ao editar. Uma menção na nota de um ticket ou lead agora leva a esse ticket ou lead.',
    },
  ],
} satisfies ChangelogEntry;
