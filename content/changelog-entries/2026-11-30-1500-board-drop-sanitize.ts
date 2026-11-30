import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1500-board-drop-sanitize',
  date: '2026-11-30',
  title: {
    en: 'Board: dropped boards and library shapes come in without embedded pages',
    es: 'Board: las pizarras y formas de biblioteca que soltás entran sin páginas embebidas',
    pt: 'Board: quadros e formas de biblioteca soltos entram sem páginas incorporadas',
  },
  items: [
    {
      product: 'board',
      en: 'Dropping a PNG or SVG that carries a board, or dragging shapes from a library, now works like pasting: embedded web pages and generated HTML frames are left out, and links that aren\'t web links are removed. The shared shape library only keeps shapes that pass the same check.',
      es: 'Soltar un PNG o SVG que trae una pizarra, o arrastrar formas de una biblioteca, ahora funciona como pegar: las páginas web embebidas y los marcos de HTML generado quedan afuera, y se sacan los links que no son links web. La biblioteca de formas compartida solo guarda formas que pasan el mismo control.',
      pt: 'Soltar um PNG ou SVG que traz um quadro, ou arrastar formas de uma biblioteca, agora funciona como colar: páginas web incorporadas e quadros de HTML gerado ficam de fora, e os links que não são links web são removidos. A biblioteca de formas compartilhada só guarda formas que passam pela mesma verificação.',
    },
  ],
} satisfies ChangelogEntry;
