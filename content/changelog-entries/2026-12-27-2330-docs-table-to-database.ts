import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-2330-docs-table-to-database',
  date: '2026-12-27',
  title: {
    en: 'Docs: turn a table into a database and keep what it had',
    es: 'Docs: convertí una tabla en base de datos sin perder lo que tenía',
    pt: 'Docs: transforme uma tabela em banco de dados sem perder o que ela tinha',
  },
  items: [
    {
      product: 'docs',
      en: 'Turn into › Database in a table\'s block menu used to swap the table for an empty database, and the cells of the table were lost. Now the cells become rows: the header row names the properties, the first column is the title, and a column of numbers, dates (2026-12-30), links or emails gets that type, so you can sort and filter it right away. Empty rows are left out, and Cmd+Z undoes it. A table no longer offers to turn into text, a heading or a list, and a database no longer offers Turn into, because both lost their contents.',
      es: 'Convertir en › Base de datos, en el menú del bloque de una tabla, la cambiaba por una base vacía, y se perdían las celdas de la tabla. Ahora las celdas pasan a ser filas: la fila de encabezado da los nombres de las propiedades, la primera columna es el título, y una columna de números, fechas (2026-12-30), links o emails toma ese tipo, así que la podés ordenar y filtrar enseguida. Las filas vacías no pasan, y Cmd+Z lo deshace. Una tabla ya no ofrece convertirse en texto, título o lista, y una base ya no ofrece Convertir en, porque las dos perdían su contenido.',
      pt: 'Transformar em › Banco de dados, no menu do bloco de uma tabela, trocava a tabela por um banco vazio, e as células da tabela se perdiam. Agora as células viram linhas: a linha de cabeçalho dá os nomes das propriedades, a primeira coluna é o título, e uma coluna de números, datas (2026-12-30), links ou emails ganha esse tipo, então você já pode ordenar e filtrar. Linhas vazias ficam de fora, e Cmd+Z desfaz. Uma tabela não oferece mais virar texto, título ou lista, e um banco não oferece mais Transformar em, porque os dois perdiam o conteúdo.',
    },
  ],
} satisfies ChangelogEntry;
