import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-1501-track-favorite-projects',
  date: '2026-12-22',
  title: {
    en: 'Track: favorite projects, initiatives and cycles',
    es: 'Track: projects, iniciativas y cycles favoritos',
    pt: 'Track: projects, iniciativas e cycles favoritos',
  },
  items: [
    {
      product: 'track',
      en: 'Projects, initiatives and cycles now have a star at the top right of their page, as in Linear. Starring one adds it to Favorites at the top of the Track sidebar, next to your favorite issues and views, and clicking it again takes it out. A cycle shows its team next to its name. Favorites are yours alone, and an archived project or team leaves the list.',
      es: 'Los projects, las iniciativas y los cycles ahora tienen una estrella arriba a la derecha de su página, como en Linear. Con la estrella prendida aparecen en Favoritos, arriba en el sidebar de Track, junto a tus issues y vistas favoritos, y otro clic los saca. Un cycle muestra su team al lado del nombre. Los favoritos son solo tuyos, y un project o team archivado sale de la lista.',
      pt: 'Os projects, as iniciativas e os cycles agora têm uma estrela no canto superior direito da página, como no Linear. Com a estrela ativada eles aparecem em Favoritos, no topo da barra lateral do Track, junto com seus issues e visualizações favoritos, e outro clique os tira. Um cycle mostra o time ao lado do nome. Os favoritos são só seus, e um project ou time arquivado sai da lista.',
    },
  ],
} satisfies ChangelogEntry;
