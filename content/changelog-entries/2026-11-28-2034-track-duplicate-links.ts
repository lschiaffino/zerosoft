import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-28-track-duplicate-links',
  date: '2026-11-28',
  title: {
    en: 'Track: a duplicate hands its links to the original',
    es: 'Track: un duplicado le pasa sus vínculos al original',
    pt: 'Track: um duplicado passa seus vínculos ao original',
  },
  items: [
    {
      product: 'track',
      en: 'Marking an issue as a duplicate now also moves its Slack threads, Zendesk and Intercom tickets, Sentry issues and Figma links to the original, as in Linear, so replies and updates from those tools land there. The summary on the original counts them, and Unmark or ⌘Z moves them back. Comments, uploaded files, pull requests and a synced GitHub issue stay on the duplicate, and nothing moves out of a private team into one with a wider audience.',
      es: 'Marcar un issue como duplicado ahora también pasa sus hilos de Slack, tickets de Zendesk e Intercom, issues de Sentry y links de Figma al original, como en Linear, así las respuestas y novedades de esas herramientas llegan ahí. El resumen en el original los cuenta, y Quitar duplicado o ⌘Z los devuelve. Los comentarios, los archivos subidos, los pull requests y el issue de GitHub sincronizado quedan en el duplicado, y nada sale de un team privado hacia uno que ve más gente.',
      pt: 'Marcar um issue como duplicado agora também passa suas threads do Slack, tickets do Zendesk e do Intercom, issues do Sentry e links do Figma ao original, como no Linear, para que as respostas e novidades dessas ferramentas cheguem lá. O resumo no original os conta, e Remover duplicado ou ⌘Z os devolve. Os comentários, os arquivos enviados, os pull requests e o issue do GitHub sincronizado ficam no duplicado, e nada sai de um team privado para um que mais gente vê.',
    },
  ],
} satisfies ChangelogEntry;
