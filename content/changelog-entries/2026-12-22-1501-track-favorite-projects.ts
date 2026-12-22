import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1501-track-favorite-projects',
  date: '2026-12-22',
  title: {
    en: 'Track: favorite projects and initiatives',
    es: 'Track: projects e iniciativas favoritos',
    pt: 'Track: projects e iniciativas favoritos',
  },
  items: [
    {
      product: 'track',
      en: 'Projects and initiatives now have a star at the top right of their page, as in Linear. Starring one adds it to Favorites at the top of the Track sidebar, next to your favorite issues and views, and clicking it again takes it out. Favorites are yours alone, and an archived project leaves the list until you unarchive it.',
      es: 'Los projects y las iniciativas ahora tienen una estrella arriba a la derecha de su página, como en Linear. Con la estrella prendida aparecen en Favoritos, arriba en el sidebar de Track, junto a tus issues y vistas favoritos, y otro clic los saca. Los favoritos son solo tuyos, y un project archivado sale de la lista hasta que lo desarchives.',
      pt: 'Os projects e as iniciativas agora têm uma estrela no canto superior direito da página, como no Linear. Com a estrela ativada eles aparecem em Favoritos, no topo da barra lateral do Track, junto com seus issues e visualizações favoritos, e outro clique os tira. Os favoritos são só seus, e um project arquivado sai da lista até você desarquivá-lo.',
    },
  ],
} satisfies ChangelogEntry;
