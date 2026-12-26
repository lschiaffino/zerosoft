import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1136-docs-table-merge-cells',
  date: '2026-12-26',
  title: {
    en: 'Docs: merge cells in tables',
    es: 'Docs: combiná celdas en las tablas',
    pt: 'Docs: mescle células nas tabelas',
  },
  items: [
    {
      product: 'docs',
      en: 'Table cells can now be merged. From the table menu, merge the active cell with the one to its right or below, or Shift+click another cell to pick a range and choose Merge cells. The text of the merged cells stays in the new one, and Unmerge cells splits it again. Merged cells keep their span when you add or delete rows and columns, and in HTML and PDF exports. Markdown has no merged cells, so the text stays in the top-left cell.',
      es: 'Ahora se pueden combinar celdas en las tablas. Desde el menú de la tabla, combiná la celda activa con la de la derecha o la de abajo, o hacé Shift+clic en otra celda para elegir un rango y tocá Combinar celdas. El texto de las celdas queda en la combinada, y Separar celdas la vuelve a dividir. Las celdas combinadas conservan su tamaño al agregar o borrar filas y columnas, y al exportar a HTML y PDF. Markdown no tiene celdas combinadas: el texto queda en la celda de arriba a la izquierda.',
      pt: 'Agora dá para mesclar células nas tabelas. No menu da tabela, mescle a célula ativa com a da direita ou a de baixo, ou faça Shift+clique em outra célula para escolher um intervalo e toque em Mesclar células. O texto das células fica na mesclada, e Desfazer mesclagem divide de novo. As células mescladas mantêm o tamanho ao adicionar ou apagar linhas e colunas, e ao exportar para HTML e PDF. O Markdown não tem células mescladas: o texto fica na célula de cima à esquerda.',
    },
  ],
} satisfies ChangelogEntry;
