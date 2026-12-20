import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0230-docs-table-wrap-resize-paste',
  date: '2026-12-20',
  title: {
    en: 'Docs: table cells that wrap, column widths by dragging, and pasting from a spreadsheet',
    es: 'Docs: celdas de tabla que ajustan el texto, ancho de columnas arrastrando y pegar desde una planilla',
    pt: 'Docs: células de tabela que quebram o texto, largura de colunas arrastando e colar de uma planilha',
  },
  items: [
    {
      product: 'docs',
      en: 'A table cell now shows all of its text: it wraps and the row grows, and Shift+Enter adds a line break inside the cell. Before, each cell was a single line and a long sentence was cut off. Drag the right border of a column to set its width (double-click to go back to fitting the page); a table wider than the page scrolls inside its own block. Paste cells copied from Google Sheets, Excel or a table from another document and they fill the grid from the cell you are in, adding the rows and columns that are missing. The row of buttons that sat under every table is gone: insert or delete a row or column and the header options are in the options menu of the table, next to the "+" that adds a row, and both only show while you hover or edit the table. Text with a "<" in a cell, like "a < b", is no longer cut at that character when saving.',
      es: 'Una celda de tabla ahora muestra todo su texto: se ajusta y la fila crece, y Shift+Enter agrega un salto de línea dentro de la celda. Antes cada celda era de una sola línea y una oración larga quedaba cortada. Arrastrá el borde derecho de una columna para darle ancho (doble clic para volver a ajustar a la página); una tabla más ancha que la página se desplaza dentro de su bloque. Pegá celdas copiadas de Google Sheets, Excel o de una tabla de otro documento y llenan la grilla desde la celda donde estás, agregando las filas y columnas que falten. La fila de botones que había debajo de cada tabla ya no está: insertar o borrar una fila o columna y las opciones de encabezado están en el menú de opciones de la tabla, al lado del "+" que agrega una fila, y los dos aparecen solo al pasar el mouse o al editar la tabla. Un texto con "<" en una celda, como "a < b", ya no se corta en ese carácter al guardar.',
      pt: 'Uma célula de tabela agora mostra todo o texto: ele quebra e a linha cresce, e Shift+Enter adiciona uma quebra de linha dentro da célula. Antes cada célula tinha uma linha só e uma frase longa ficava cortada. Arraste a borda direita de uma coluna para definir a largura (clique duas vezes para voltar a ajustar à página); uma tabela mais larga que a página rola dentro do próprio bloco. Cole células copiadas do Google Sheets, do Excel ou de uma tabela de outro documento e elas preenchem a grade a partir da célula em que você está, adicionando as linhas e colunas que faltarem. A fileira de botões que ficava abaixo de cada tabela saiu: inserir ou apagar uma linha ou coluna e as opções de cabeçalho estão no menu de opções da tabela, ao lado do "+" que adiciona uma linha, e os dois só aparecem ao passar o mouse ou ao editar a tabela. Um texto com "<" em uma célula, como "a < b", não é mais cortado nesse caractere ao salvar.',
    },
  ],
} satisfies ChangelogEntry;
