import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1348-pulse-outbound-clicks',
  date: '2026-12-19',
  title: {
    en: 'Pulse: outbound clicks on the web dashboard',
    es: 'Pulse: clics salientes en el tablero web',
    pt: 'Pulse: cliques de saída no painel web',
  },
  items: [
    {
      product: 'pulse',
      en: 'Web analytics has a new Outbound clicks tab next to entry and end pages. It lists the links to other sites that visitors clicked, with how many visitors and clicks each one got, and each row opens the link in a new tab. It uses the clicks the snippet already records, so there is nothing to install, and it follows the page filters: filter by a page to see where people leave from it.',
      es: 'La analítica web tiene una pestaña nueva, Clics salientes, junto a las páginas de entrada y de salida. Lista los links a otros sitios que clickearon tus visitantes, con cuántos visitantes y clics tuvo cada uno, y cada fila abre el link en otra pestaña. Usa los clics que el snippet ya registra, así que no hay nada que instalar, y sigue los filtros de la página: filtrá por una página para ver hacia dónde se van desde ahí.',
      pt: 'O analytics web tem uma aba nova, Cliques de saída, ao lado das páginas de entrada e de saída. Ela lista os links para outros sites que seus visitantes clicaram, com quantos visitantes e cliques cada um teve, e cada linha abre o link em outra aba. Usa os cliques que o snippet já registra, então não há nada para instalar, e segue os filtros da página: filtre por uma página para ver para onde as pessoas vão a partir dela.',
    },
  ],
} satisfies ChangelogEntry;
