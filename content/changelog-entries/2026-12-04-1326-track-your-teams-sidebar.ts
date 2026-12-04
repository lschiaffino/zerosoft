import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-track-your-teams-sidebar',
  date: '2026-12-04',
  title: {
    en: '"Your teams" in the Track sidebar is never left empty',
    es: '"Your teams" en el sidebar de Track ya no queda vacío',
    pt: '"Your teams" na barra lateral do Track não fica mais vazio',
  },
  items: [
    {
      product: 'track',
      en: 'The "Your teams" section of the Track sidebar could show its title with nothing under it: while the teams loaded (one page of 100 at a time), when the request failed, or when the sidebar was redrawn. Teams now show as soon as the first 100 arrive, a placeholder marks the loading, a failed request says so with a Try again button, and the list comes back if the sidebar is redrawn.',
      es: 'La sección "Your teams" del sidebar de Track podía mostrar el título sin nada abajo: mientras cargaban los equipos (de a 100 por pedido), cuando el pedido fallaba o cuando el sidebar se volvía a dibujar. Ahora los equipos aparecen apenas llegan los primeros 100, un marcador indica que está cargando, si el pedido falla lo dice con un botón para reintentar, y la lista vuelve si el sidebar se redibuja.',
      pt: 'A seção "Your teams" da barra lateral do Track podia mostrar o título sem nada embaixo: enquanto as equipes carregavam (100 por pedido), quando o pedido falhava ou quando a barra lateral era redesenhada. Agora as equipes aparecem assim que chegam as primeiras 100, um marcador mostra que está carregando, se o pedido falha isso aparece com um botão para tentar de novo, e a lista volta se a barra lateral for redesenhada.',
    },
  ],
} satisfies ChangelogEntry;
