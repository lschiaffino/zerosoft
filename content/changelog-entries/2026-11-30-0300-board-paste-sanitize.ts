import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-0300-board-paste-sanitize',
  date: '2026-11-30',
  title: {
    en: 'Board: pasted elements come in without embedded pages',
    es: 'Board: lo pegado entra sin páginas embebidas',
    pt: 'Board: o que é colado entra sem páginas incorporadas',
  },
  items: [
    {
      product: 'board',
      en: 'When you paste elements copied from another board, embedded web pages and generated HTML frames are left out, and links that aren\'t web links are removed. Shapes, text and images paste as before, and you can still add web embeds from the toolbar.',
      es: 'Cuando pegás elementos copiados de otra pizarra, las páginas web embebidas y los marcos de HTML generado quedan afuera, y se sacan los links que no son links web. Las formas, los textos y las imágenes se pegan como siempre, y los embebidos web se siguen agregando desde la barra.',
      pt: 'Quando você cola elementos copiados de outro quadro, as páginas web incorporadas e os quadros de HTML gerado ficam de fora, e os links que não são links web são removidos. Formas, textos e imagens são colados como antes, e você ainda pode adicionar incorporações web pela barra.',
    },
  ],
} satisfies ChangelogEntry;
