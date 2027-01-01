import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1340-docs-breadcrumb-siblings',
  date: '2026-12-31',
  title: {
    en: 'Docs: jump to the pages next to this one from the breadcrumb',
    es: 'Docs: pasá a las páginas de al lado desde el breadcrumb',
    pt: 'Docs: vá para as páginas ao lado pelo breadcrumb',
  },
  items: [
    {
      product: 'docs',
      en: 'The / between two parts of a page’s breadcrumb is now a button. It lists every page under the part on its left, with the one you’re on marked, so you can move sideways in a wiki without opening the sidebar. Arrow keys and Enter work, and Esc or a click outside closes it. On a phone, the / before the page title does the same.',
      es: 'La / entre dos partes del breadcrumb de una página ahora es un botón. Lista todas las páginas que cuelgan de la parte de su izquierda, con la que estás marcada, así te movés de costado en una wiki sin abrir el sidebar. Andan las flechas y Enter, y se cierra con Esc o con un clic afuera. En el teléfono, la / antes del título de la página hace lo mismo.',
      pt: 'A / entre duas partes do breadcrumb de uma página agora é um botão. Ela lista todas as páginas abaixo da parte à esquerda, com a que você está marcada, para você navegar de lado numa wiki sem abrir o sidebar. As setas e o Enter funcionam, e Esc ou um clique fora fecha. No celular, a / antes do título da página faz o mesmo.',
    },
  ],
} satisfies ChangelogEntry;
