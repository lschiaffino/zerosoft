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
      en: 'Marking an issue as a duplicate now also moves its links to the original, as in Linear: Slack threads, Zendesk and Intercom tickets, Sentry issues, Figma and other links. Slack replies then arrive on the original as comments, and when the original is completed its threads and tickets get the note and its Sentry issues are resolved. If the original is itself a duplicate, they go as far down the chain as the same rules allow. The summary on the original counts the ones it received, and Unmark duplicate or ⌘Z moves them back. Comments, uploaded files, pull requests and a synced GitHub issue stay on the duplicate. Nothing moves out of a private team into one with a wider audience, and Slack threads and tickets only move between teams that the same people can see.',
      es: 'Marcar un issue como duplicado ahora también pasa sus vínculos al original, como en Linear: hilos de Slack, tickets de Zendesk e Intercom, issues de Sentry, Figma y otros links. Las respuestas en Slack llegan entonces al original como comentarios, y cuando completás el original sus hilos y tickets reciben la nota y sus issues de Sentry se resuelven. Si el original también es un duplicado, siguen por la cadena hasta donde lo permiten las mismas reglas. El resumen en el original cuenta los que recibió, y Quitar duplicado o ⌘Z los devuelve. Los comentarios, los archivos subidos, los pull requests y el issue de GitHub sincronizado quedan en el duplicado. Nada sale de un team privado hacia uno que ve más gente, y los hilos de Slack y los tickets solo pasan entre teams que ve la misma gente.',
      pt: 'Marcar um issue como duplicado agora também passa seus vínculos ao original, como no Linear: threads do Slack, tickets do Zendesk e do Intercom, issues do Sentry, Figma e outros links. As respostas no Slack chegam então ao original como comentários, e quando o original é concluído suas threads e tickets recebem a nota e seus issues do Sentry são resolvidos. Se o original também for um duplicado, eles seguem pela cadeia até onde as mesmas regras permitem. O resumo no original conta os que recebeu, e Remover duplicado ou ⌘Z os devolve. Os comentários, os arquivos enviados, os pull requests e o issue do GitHub sincronizado ficam no duplicado. Nada sai de um team privado para um que mais gente vê, e threads do Slack e tickets só passam entre teams que as mesmas pessoas veem.',
    },
  ],
} satisfies ChangelogEntry;
