import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0500-docs-find-replace',
  date: '2026-12-31',
  title: {
    en: 'Docs: replace text from the Cmd+F bar',
    es: 'Docs: reemplazá texto desde la barra de Cmd+F',
    pt: 'Docs: substitua texto pela barra do Cmd+F',
  },
  items: [
    {
      product: 'docs',
      en: 'The find bar (Cmd+F) has a Find and replace button that opens a second row. Replace changes the highlighted match and moves to the next one; Replace all changes every match in the title, the text, captions and table cells at once. Enter replaces one and Cmd+Enter replaces all. Bold, colors and comments stay on the new text, and page links and date mentions are left alone. One Cmd+Z undoes a Replace all. It shows up only on pages you can edit.',
      es: 'La barra de buscar (Cmd+F) tiene un botón Buscar y reemplazar que abre una segunda fila. Reemplazar cambia la coincidencia marcada y pasa a la siguiente; Reemplazar todo cambia todas las del título, el texto, las leyendas y las celdas de las tablas de una vez. Enter reemplaza una y Cmd+Enter reemplaza todas. La negrita, los colores y los comentarios quedan en el texto nuevo, y los links a páginas y las menciones de fecha no se tocan. Un Cmd+Z deshace un Reemplazar todo. Aparece solo en las páginas que podés editar.',
      pt: 'A barra de busca (Cmd+F) tem um botão Localizar e substituir que abre uma segunda linha. Substituir troca a ocorrência destacada e vai para a próxima; Substituir tudo troca todas as do título, do texto, das legendas e das células das tabelas de uma vez. Enter substitui uma e Cmd+Enter substitui todas. Negrito, cores e comentários continuam no texto novo, e links para páginas e menções de data não são alterados. Um Cmd+Z desfaz um Substituir tudo. Aparece só nas páginas que você pode editar.',
    },
  ],
} satisfies ChangelogEntry;
