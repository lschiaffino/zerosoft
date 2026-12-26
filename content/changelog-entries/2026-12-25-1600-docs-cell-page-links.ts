import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1600-docs-cell-page-links',
  date: '2026-12-25',
  title: {
    en: 'Docs: link pages from a table cell with [[',
    es: 'Docs: links a páginas desde una celda con [[',
    pt: 'Docs: links para páginas a partir de uma célula com [[',
  },
  items: [
    {
      product: 'docs',
      en: 'Type [[ in a table cell to search your pages and insert a link. The link shows the current title of the page, opens it with a click, and follows the same permissions as links in the text: someone who cannot open the page sees "Private page".',
      es: 'Escribí [[ en una celda para buscar entre tus páginas e insertar un link. El link muestra el título actual de la página, la abre con un clic y sigue los mismos permisos que los links del texto: quien no puede abrir la página ve "Página privada".',
      pt: 'Digite [[ em uma célula para buscar entre suas páginas e inserir um link. O link mostra o título atual da página, abre com um clique e segue as mesmas permissões dos links do texto: quem não pode abrir a página vê "Página privada".',
    },
  ],
} satisfies ChangelogEntry;
