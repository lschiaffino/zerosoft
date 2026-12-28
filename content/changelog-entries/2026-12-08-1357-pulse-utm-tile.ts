import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1357-pulse-utm-tile',
  date: '2026-12-08',
  title: {
    en: 'Pulse: UTM medium, campaign, content and term on the web analytics page',
    es: 'Pulse: medium, campaign, content y term de UTM en la analítica web',
    pt: 'Pulse: medium, campaign, content e term de UTM no analytics web',
  },
  items: [
    {
      product: 'pulse',
      en: 'The web analytics page has a UTM tile with five tabs: source, medium, campaign, content and term, like PostHog. Each one counts visitors and pageviews by the first page of each visit, so a visit that lands with ?utm_campaign=winter and then browses three pages counts as one visitor and four pageviews for that campaign. Click a row to filter the whole page by that value: it shows as a chip and stays in the URL. Referrers now have their own tile.',
      es: 'La analítica web tiene un bloque de UTM con cinco pestañas: source, medium, campaign, content y term, como PostHog. Cada una cuenta visitantes y páginas vistas por la primera página de cada visita: una visita que entra con ?utm_campaign=winter y después recorre tres páginas cuenta como un visitante y cuatro páginas vistas para esa campaña. Tocá una fila para filtrar toda la página por ese valor: queda como chip y en la URL. Los referentes pasan a tener su propio bloque.',
      pt: 'O analytics web tem um bloco de UTM com cinco abas: source, medium, campaign, content e term, como o PostHog. Cada uma conta visitantes e visualizações pela primeira página de cada visita: uma visita que entra com ?utm_campaign=winter e depois passa por três páginas conta como um visitante e quatro visualizações para essa campanha. Clique em uma linha para filtrar a página inteira por esse valor: ele fica como chip e na URL. Os referenciadores passam a ter um bloco próprio.',
    },
  ],
} satisfies ChangelogEntry;
