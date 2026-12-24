import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1610-track-favorites-section',
  date: '2026-12-23',
  title: {
    en: 'Track: Favorites is its own section in the sidebar',
    es: 'Track: Favoritas tiene su propia sección en el sidebar',
    pt: 'Track: Favoritos é uma seção própria da barra lateral',
  },
  items: [
    {
      product: 'track',
      en: 'Favorites showed under the Your teams title, as if they were teams. They now have their own section above Your teams, with a title like Workspace and Your teams, as in Linear.',
      es: 'Lo que marcás con estrella aparecía debajo del título Tus equipos, como si fueran equipos. Ahora tiene su propia sección, Favoritas, arriba de Tus equipos, con un título como Workspace y Tus equipos, como en Linear.',
      pt: 'Os favoritos apareciam embaixo do título Suas equipes, como se fossem equipes. Agora têm sua própria seção acima de Suas equipes, com um título como Workspace e Suas equipes, como no Linear.',
    },
  ],
} satisfies ChangelogEntry;
