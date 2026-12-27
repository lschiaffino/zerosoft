import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2130-docs-table-rich-text',
  date: '2026-12-24',
  title: {
    en: 'Docs: bold, italics and links inside table cells',
    es: 'Docs: negrita, cursiva y links dentro de las celdas de una tabla',
    pt: 'Docs: negrito, itálico e links dentro das células de uma tabela',
  },
  items: [
    {
      product: 'docs',
      en: 'Text inside a table cell can now be bold, italic, underlined, struck through or inline code, and it can carry a link. Select the text and use the bar that appears, or the usual shortcuts (Cmd or Ctrl with B, I, U, E, Shift+S and K). Cmd or Ctrl plus click opens a link from the editor. Shared and published pages, Markdown and HTML exports and the Notion sync keep the format. Tables you already had look the same and take the new format the first time you edit them. Undo in a cell now follows the page history.',
      es: 'El texto de una celda de tabla ahora puede ir en negrita, cursiva, subrayado, tachado o como código, y puede llevar un link. Seleccioná el texto y usá la barra que aparece, o los atajos de siempre (Cmd o Ctrl con B, I, U, E, Shift+S y K). Cmd o Ctrl más clic abre un link desde el editor. Las páginas compartidas y publicadas, los exports a Markdown y HTML y la sincronización con Notion conservan el formato. Las tablas que ya tenías se ven igual y pasan al formato nuevo la primera vez que las editás. Deshacer dentro de una celda ahora sigue el historial de la página.',
      pt: 'O texto de uma célula de tabela agora pode ficar em negrito, itálico, sublinhado, tachado ou como código, e pode ter um link. Selecione o texto e use a barra que aparece, ou os atalhos de sempre (Cmd ou Ctrl com B, I, U, E, Shift+S e K). Cmd ou Ctrl mais clique abre um link no editor. As páginas compartilhadas e publicadas, as exportações para Markdown e HTML e a sincronização com o Notion mantêm o formato. As tabelas que você já tinha continuam iguais e passam ao novo formato na primeira vez que forem editadas. Desfazer dentro de uma célula agora segue o histórico da página.',
    },
  ],
} satisfies ChangelogEntry;
