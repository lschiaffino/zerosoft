import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-crm-home-recently-viewed',
  date: '2027-01-02',
  title: {
    en: 'Recently viewed on the CRM home',
    es: 'Vistos hace poco en el inicio del CRM',
    pt: 'Vistos recentemente no início do CRM',
  },
  items: [
    {
      product: 'crm',
      en: 'The CRM home now starts with the last records you opened, newest first, so you can get back to what you were working on in one click. It is the same list ⌘K shows, kept only in your browser, and it leaves out anything deleted or that you can no longer see.',
      es: 'El inicio del CRM ahora arranca con los últimos registros que abriste, el más nuevo primero, así volvés a lo que estabas trabajando con un click. Es la misma lista que muestra ⌘K, guardada solo en tu navegador, y no incluye nada borrado ni lo que ya no podés ver.',
      pt: 'O início do CRM agora começa com os últimos registros que você abriu, o mais novo primeiro, para você voltar ao que estava fazendo com um clique. É a mesma lista que o ⌘K mostra, guardada só no seu navegador, e ela deixa de fora o que foi apagado ou o que você não pode mais ver.',
    },
  ],
} satisfies ChangelogEntry;
