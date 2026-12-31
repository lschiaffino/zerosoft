import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1230-docs-find-table-cells',
  date: '2026-12-28',
  title: {
    en: 'Docs: Cmd+F now finds text inside table cells',
    es: 'Docs: Cmd+F ahora encuentra texto adentro de las celdas de una tabla',
    pt: 'Docs: Cmd+F agora encontra texto dentro das células de uma tabela',
  },
  items: [
    {
      product: 'docs',
      en: 'The find bar on a page now searches the cells of simple tables as well as the title and the text. Matches are counted and highlighted in order of the page, and Enter takes you to the cell. Tables turned into databases are not searched yet.',
      es: 'La barra para buscar en una página ahora también busca en las celdas de las tablas simples, además del título y el texto. Las coincidencias se cuentan y se resaltan en el orden de la página, y con Enter llegás a la celda. Las tablas convertidas en bases de datos todavía no se buscan.',
      pt: 'A barra de busca de uma página agora também procura nas células das tabelas simples, além do título e do texto. As ocorrências são contadas e destacadas na ordem da página, e com Enter você chega à célula. As tabelas transformadas em bancos de dados ainda não são pesquisadas.',
    },
  ],
} satisfies ChangelogEntry;
