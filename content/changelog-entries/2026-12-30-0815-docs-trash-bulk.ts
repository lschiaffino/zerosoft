import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0815-docs-trash-bulk',
  date: '2026-12-30',
  title: {
    en: 'Docs: search the trash and restore or delete several pages at once',
    es: 'Docs: buscá en la papelera y restaurá o borrá varias páginas juntas',
    pt: 'Docs: busque na lixeira e restaure ou exclua várias páginas de uma vez',
  },
  items: [
    {
      product: 'docs',
      en: 'The trash has a search box once it holds a few pages, and a checkbox on each page. Select some, or Select all for what the search shows, and restore them in one go. Workspace admins can also delete them forever together, after confirming.',
      es: 'La papelera tiene un buscador cuando junta varias páginas, y una casilla en cada una. Elegí algunas, o Elegir todas para lo que muestra la búsqueda, y restauralas de una vez. Los admins del workspace también pueden borrarlas para siempre juntas, después de confirmar.',
      pt: 'A lixeira tem uma busca quando junta algumas páginas, e uma caixa em cada uma. Selecione algumas, ou Selecionar todas para o que a busca mostra, e restaure tudo de uma vez. Os admins do workspace também podem excluí-las para sempre juntas, depois de confirmar.',
    },
  ],
} satisfies ChangelogEntry;
