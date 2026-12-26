import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1700-docs-page-font',
  date: '2026-12-25',
  title: {
    en: 'Docs: choose the font of a page',
    es: 'Docs: elegí la tipografía de una página',
    pt: 'Docs: escolha a fonte de uma página',
  },
  items: [
    {
      product: 'docs',
      en: 'The page menu now has three fonts: Default, Serif and Mono. The choice changes the title and the text of that page, is saved with it, and everyone who opens the page in the app sees it the same. Code blocks keep their own font.',
      es: 'El menú de la página ahora tiene tres tipografías: Predeterminada, Serif y Mono. La elección cambia el título y el texto de esa página, queda guardada con ella y todos los que la abren en la app la ven igual. Los bloques de código mantienen su letra.',
      pt: 'O menu da página agora tem três fontes: Padrão, Serif e Mono. A escolha muda o título e o texto dessa página, fica salva com ela e todos que abrem a página no app veem igual. Os blocos de código mantêm a própria fonte.',
    },
  ],
} satisfies ChangelogEntry;
