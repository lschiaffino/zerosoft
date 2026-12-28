import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-2230-social-analytics-hydration',
  date: '2026-12-04',
  title: {
    en: 'Social analytics: no cut emoji in the post list, and the first visit in your time zone loads once',
    es: 'Analítica de Social: sin emojis cortados en la lista de publicaciones, y la primera visita en tu zona horaria carga una sola vez',
    pt: 'Análise do Social: sem emojis cortados na lista de publicações, e a primeira visita no seu fuso horário carrega uma vez só',
  },
  items: [
    {
      product: 'social',
      en: 'A long post whose first 120 characters ended in the middle of an emoji showed a “�” in By post. The excerpt now cuts between characters.',
      es: 'Una publicación larga cuyos primeros 120 caracteres terminaban en medio de un emoji mostraba un “�” en Por publicación. Ahora el extracto corta entre caracteres.',
      pt: 'Uma publicação longa cujos primeiros 120 caracteres terminavam no meio de um emoji mostrava um “�” em Por publicação. Agora o trecho corta entre caracteres.',
    },
    {
      product: 'social',
      en: 'The first time you open an analytics page in a time zone other than UTC, it reloads in your time zone after the page finished arriving, not halfway, so the dashboard no longer shows twice for a moment. Applies to every app with analytics.',
      es: 'La primera vez que abrís una página de analítica en una zona horaria distinta de UTC, se vuelve a pedir en tu zona cuando la página terminó de llegar, no a mitad de camino: el tablero ya no aparece dos veces por un momento. Vale para todas las apps con analítica.',
      pt: 'Na primeira vez que você abre uma página de análise num fuso horário diferente de UTC, ela é pedida de novo no seu fuso quando a página terminou de chegar, não no meio do caminho: o painel não aparece mais duas vezes por um momento. Vale para todos os apps com análise.',
    },
  ],
} satisfies ChangelogEntry;
