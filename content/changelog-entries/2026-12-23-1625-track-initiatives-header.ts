import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1625-track-initiatives-header',
  date: '2026-12-23',
  title: {
    en: 'Track: New initiative sits in the page header',
    es: 'Track: Nueva initiative va en la cabecera de la página',
    pt: 'Track: Nova initiative fica no cabeçalho da página',
  },
  items: [
    {
      product: 'track',
      en: 'On the Initiatives page the New initiative button was on a row of its own below the title. It now sits in the header next to the title, like New project on the Projects page.',
      es: 'En la página de Initiatives el botón Nueva initiative estaba solo en una fila debajo del título. Ahora va en la cabecera al lado del título, como Nuevo project en la página de Projects.',
      pt: 'Na página de Initiatives o botão Nova initiative ficava sozinho em uma linha embaixo do título. Agora fica no cabeçalho ao lado do título, como Novo project na página de Projects.',
    },
  ],
} satisfies ChangelogEntry;
