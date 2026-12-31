import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0300-crew-pr-resolved-threads',
  date: '2026-12-28',
  title: {
    en: 'Crew: resolved review threads stay out of the pull request feedback',
    es: 'Crew: los hilos resueltos del pull request ya no vuelven al agente',
    pt: 'Crew: as conversas resolvidas do pull request não voltam mais para o agente',
  },
  items: [
    {
      product: 'crew',
      en: 'When you bring in the comments of a task\'s pull request, comment threads that were already resolved on GitHub used to show up checked, so the agent went back to feedback that was already handled. Now they are left out, replies included. If GitHub doesn\'t let your token read which threads are resolved, every comment shows up as before. It works the same in workspaces.',
      es: 'Cuando traés los comentarios del pull request de una tarea, los hilos que ya estaban resueltos en GitHub aparecían tildados y el agente volvía sobre algo ya atendido. Ahora quedan afuera, con sus respuestas. Si GitHub no le deja a tu token leer qué hilos están resueltos, se ven todos los comentarios como antes. Funciona igual en los espacios de trabajo.',
      pt: 'Quando você traz os comentários do pull request de uma tarefa, as conversas que já estavam resolvidas no GitHub apareciam marcadas e o agente voltava a algo já resolvido. Agora elas ficam de fora, com as respostas. Se o GitHub não deixar seu token ler quais conversas estão resolvidas, todos os comentários aparecem como antes. Funciona igual nos espaços de trabalho.',
    },
  ],
} satisfies ChangelogEntry;
