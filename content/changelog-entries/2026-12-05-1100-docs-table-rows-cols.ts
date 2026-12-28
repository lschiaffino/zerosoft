import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1100-docs-table-rows-cols',
  date: '2026-12-05',
  title: {
    en: 'Docs: insert and delete rows and columns in a table, and a header column',
    es: 'Docs: insertar y borrar filas y columnas en una tabla, y columna de encabezado',
    pt: 'Docs: inserir e apagar linhas e colunas em uma tabela, e coluna de cabeçalho',
  },
  items: [
    {
      product: 'docs',
      en: 'The bar under a table now has buttons to add a row above or below and a column to the left or right of the cell you are in, and to delete that row or column. Before, you could only add rows and columns at the end. A new "Header column" option marks the first column as a header, and it carries over to published pages and to the Notion sync.',
      es: 'La barra debajo de una tabla ahora tiene botones para agregar una fila arriba o abajo y una columna a la izquierda o a la derecha de la celda donde estás, y para borrar esa fila o columna. Antes solo se podían agregar filas y columnas al final. Una opción nueva, "Columna de encabezado", marca la primera columna como encabezado y se mantiene en las páginas publicadas y en la sincronización con Notion.',
      pt: 'A barra abaixo de uma tabela agora tem botões para adicionar uma linha acima ou abaixo e uma coluna à esquerda ou à direita da célula em que você está, e para apagar essa linha ou coluna. Antes só era possível adicionar linhas e colunas no fim. Uma nova opção, "Coluna de cabeçalho", marca a primeira coluna como cabeçalho e vale nas páginas publicadas e na sincronização com o Notion.',
    },
  ],
} satisfies ChangelogEntry;
