import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1550-track-update-reactions',
  date: '2026-12-23',
  title: {
    en: 'Track: reactions on updates line up with the text',
    es: 'Track: las reacciones de los updates van alineadas con el texto',
    pt: 'Track: as reações dos updates ficam alinhadas com o texto',
  },
  items: [
    {
      product: 'track',
      en: 'In the updates of projects and initiatives, the reactions of an update and of its comments started further in than the text above them. They now start where the text starts.',
      es: 'En los updates de projects e initiatives, las reacciones de un update y de sus comentarios empezaban más adentro que el texto de arriba. Ahora empiezan donde empieza el texto.',
      pt: 'Nos updates de projects e initiatives, as reações de um update e dos seus comentários começavam mais para dentro que o texto de cima. Agora começam onde começa o texto.',
    },
  ],
} satisfies ChangelogEntry;
