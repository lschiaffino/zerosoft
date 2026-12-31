import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1144-docs-drag-page-between-windows',
  date: '2026-12-26',
  title: {
    en: 'Docs: drag a page into another open page',
    es: 'Docs: arrastrá una página a otra página abierta',
    pt: 'Docs: arraste uma página para outra página aberta',
  },
  items: [
    {
      product: 'docs',
      en: 'Drag the row of a subpage into a page open in another window, and the subpage moves there, with its row where you dropped it. It also works when you drop it on a page in the sidebar of another window, or drag a page from the sidebar into the open page. You need to be able to edit both pages.',
      es: 'Arrastrá la fila de una subpágina a una página abierta en otra ventana y la subpágina se muda ahí, con su fila donde la soltaste. También anda si la soltás sobre una página del árbol del costado de otra ventana, o si arrastrás una página del árbol a la página abierta. Tenés que poder editar las dos páginas.',
      pt: 'Arraste a linha de uma subpágina para uma página aberta em outra janela e a subpágina se move para lá, com a linha onde você soltou. Também funciona ao soltar sobre uma página da árvore lateral de outra janela, ou ao arrastar uma página da árvore para a página aberta. Você precisa poder editar as duas páginas.',
    },
  ],
} satisfies ChangelogEntry;
