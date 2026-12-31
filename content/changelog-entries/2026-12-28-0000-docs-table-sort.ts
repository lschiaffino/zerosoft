import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0000-docs-table-sort',
  date: '2026-12-28',
  title: {
    en: 'Docs: sort a table by any column',
    es: 'Docs: ordená una tabla por cualquier columna',
    pt: 'Docs: ordene uma tabela por qualquer coluna',
  },
  items: [
    {
      product: 'docs',
      en: 'The table options menu (···) now has "Sort column A → Z" and "Sort column Z → A" for the column you are in, without turning the table into a database. The header row stays on top, whole rows move with their background colors, numbers sort as numbers ("item 2" before "item 10"), case and accents are ignored, and empty cells go last. It is off when the table has merged cells.',
      es: 'El menú de opciones de la tabla (···) ahora tiene "Ordenar la columna de A a Z" y "de Z a A" para la columna en la que estás, sin pasar la tabla a base de datos. La fila de encabezado queda arriba, las filas se mueven enteras con sus colores de fondo, los números se ordenan como números ("item 2" antes que "item 10"), no importan mayúsculas ni tildes, y las celdas vacías van al final. No está disponible si la tabla tiene celdas combinadas.',
      pt: 'O menu de opções da tabela (···) agora tem "Ordenar a coluna de A a Z" e "de Z a A" para a coluna em que você está, sem transformar a tabela em banco de dados. A linha de cabeçalho fica em cima, as linhas se movem inteiras com as cores de fundo, os números são ordenados como números ("item 2" antes de "item 10"), maiúsculas e acentos não importam, e as células vazias vão para o final. Não fica disponível se a tabela tiver células mescladas.',
    },
  ],
} satisfies ChangelogEntry;
