import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1800-docs-long-pages-faster',
  date: '2026-12-25',
  title: {
    en: 'Docs: long pages respond faster when you add a block',
    es: 'Docs: las páginas largas responden más rápido al agregar un bloque',
    pt: 'Docs: páginas longas respondem mais rápido ao adicionar um bloco',
  },
  items: [
    {
      product: 'docs',
      en: 'On a page with hundreds of blocks, pressing Enter made the browser redo the styles of the whole page. Now it only works on the new block, so adding blocks to a long page stays quick.',
      es: 'En una página con cientos de bloques, cada Enter hacía que el navegador volviera a calcular los estilos de toda la página. Ahora solo trabaja sobre el bloque nuevo, así que agregar bloques en una página larga sigue siendo rápido.',
      pt: 'Em uma página com centenas de blocos, cada Enter fazia o navegador recalcular os estilos da página inteira. Agora ele só trabalha no bloco novo, então adicionar blocos em uma página longa continua rápido.',
    },
  ],
} satisfies ChangelogEntry;
