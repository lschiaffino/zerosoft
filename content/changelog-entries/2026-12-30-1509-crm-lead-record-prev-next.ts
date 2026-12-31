import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1509-crm-lead-record-prev-next',
  date: '2026-12-30',
  title: {
    en: 'CRM: previous and next lead from the lead record page',
    es: 'CRM: lead anterior y siguiente desde la ficha del lead',
    pt: 'CRM: lead anterior e próximo a partir do registro do lead',
  },
  items: [
    {
      product: 'crm',
      en: 'A lead opened from the leads table or board now shows ‹ › and its position ("2 of 25") at the top, like contacts, companies and deals. The buttons and the J and K keys go to the previous and next lead in the order of that list, with its filters, and Back returns to it.',
      es: 'Un lead abierto desde la tabla o el board de leads ahora muestra arriba ‹ › y su posición ("2 de 25"), como los contactos, las empresas y los deals. Los botones y las teclas J y K pasan al lead anterior y al siguiente en el orden de esa lista, con sus filtros, y Volver regresa a ella.',
      pt: 'Um lead aberto a partir da tabela ou do quadro de leads agora mostra ‹ › e sua posição ("2 de 25") no topo, como contatos, empresas e negócios. Os botões e as teclas J e K levam ao lead anterior e ao próximo na ordem dessa lista, com seus filtros, e Voltar retorna a ela.',
    },
  ],
} satisfies ChangelogEntry;
