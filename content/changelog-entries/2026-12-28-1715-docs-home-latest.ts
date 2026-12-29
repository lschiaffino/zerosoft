import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1715-docs-home-latest',
  date: '2026-12-28',
  title: {
    en: 'Docs: a tidier list of latest pages',
    es: 'Docs: la lista de últimas páginas, más prolija',
    pt: 'Docs: a lista de páginas recentes, mais organizada',
  },
  items: [
    {
      product: 'docs',
      en: 'On the Docs home, every page in Latest pages has an icon, like in the sidebar, so titles line up whether or not a page has an emoji. The Edited column says how long ago, like "5 minutes ago", instead of the full date and time with the year.',
      es: 'En el inicio de Docs, cada página de Últimas páginas tiene ícono, como en el sidebar, así los títulos quedan alineados tengan emoji o no. La columna Editada dice hace cuánto, como "hace 5 minutos", en vez de la fecha y hora completas con el año.',
      pt: 'No início do Docs, cada página em Páginas recentes tem ícone, como na barra lateral, então os títulos ficam alinhados com ou sem emoji. A coluna Editada diz há quanto tempo, como "há 5 minutos", em vez da data e hora completas com o ano.',
    },
    {
      product: 'platform',
      en: 'Something saved a few seconds ago now says "now" instead of "this minute", wherever times are shown as how long ago.',
      es: 'Algo guardado hace unos segundos ahora dice "ahora" en vez de "este minuto", en todos los lugares que muestran hace cuánto pasó.',
      pt: 'Algo salvo há poucos segundos agora diz "agora" em vez de "este minuto", em todos os lugares que mostram há quanto tempo foi.',
    },
  ],
} satisfies ChangelogEntry;
