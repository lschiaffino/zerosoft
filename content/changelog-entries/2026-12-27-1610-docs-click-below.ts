import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1610-docs-click-below',
  date: '2026-12-27',
  title: {
    en: 'Docs: click below the last block to keep writing',
    es: 'Docs: hacé click debajo del último bloque para seguir escribiendo',
    pt: 'Docs: clique abaixo do último bloco para continuar escrevendo',
  },
  items: [
    {
      product: 'docs',
      en: 'When a page ended in a toggle, an image, a table, a divider or a database, clicking the empty space below it did nothing, so there was no obvious way to add text after it. Now that click puts the cursor on a new line at the end of the page, or on the empty line that is already there.',
      es: 'Cuando una página terminaba en un toggle, una imagen, una tabla, un divisor o una base, hacer click en el espacio vacío de abajo no hacía nada, y no había una forma clara de escribir después. Ahora ese click te deja el cursor en una línea nueva al final de la página, o en la línea vacía que ya estaba ahí.',
      pt: 'Quando uma página terminava em um toggle, uma imagem, uma tabela, um divisor ou um banco, clicar no espaço vazio abaixo não fazia nada, e não havia um jeito claro de escrever depois. Agora esse clique coloca o cursor em uma linha nova no fim da página, ou na linha vazia que já estava lá.',
    },
  ],
} satisfies ChangelogEntry;
