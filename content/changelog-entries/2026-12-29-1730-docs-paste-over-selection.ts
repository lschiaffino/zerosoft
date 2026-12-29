import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1730-docs-paste-over-selection',
  date: '2026-12-29',
  title: {
    en: 'Docs: pasting over selected blocks replaces them',
    es: 'Docs: pegar con bloques seleccionados los reemplaza',
    pt: 'Docs: colar com blocos selecionados os substitui',
  },
  items: [
    {
      product: 'docs',
      en: 'With several blocks selected (Esc and Shift+arrows, Shift+click or dragging across them), ⌘V / Ctrl+V did nothing. Now what you paste takes their place, as in any text editor: Markdown, lists and headings come in as real blocks, one line comes in as a paragraph, and the cursor ends right after what you pasted. A selected toggle is replaced together with what is inside it. Pasting an image still leaves the selection alone.',
      es: 'Con varios bloques seleccionados (Esc y Shift+flechas, Shift+click o arrastrando por encima), ⌘V / Ctrl+V no hacía nada. Ahora lo que pegás ocupa su lugar, como en cualquier editor de texto: Markdown, listas y títulos entran como bloques de verdad, una línea entra como párrafo y el cursor queda justo después de lo pegado. Un toggle seleccionado se reemplaza junto con lo que tiene adentro. Pegar una imagen sigue sin tocar la selección.',
      pt: 'Com vários blocos selecionados (Esc e Shift+setas, Shift+clique ou arrastando por cima), ⌘V / Ctrl+V não fazia nada. Agora o que você cola ocupa o lugar deles, como em qualquer editor de texto: Markdown, listas e títulos entram como blocos de verdade, uma linha entra como parágrafo e o cursor fica logo depois do que foi colado. Um toggle selecionado é substituído junto com o que tem dentro. Colar uma imagem continua sem mexer na seleção.',
    },
  ],
} satisfies ChangelogEntry;
