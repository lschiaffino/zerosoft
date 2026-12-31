import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0450-track-crew-session',
  date: '2026-12-16',
  title: {
    en: 'Track: talk to the Crew agent from the issue',
    es: 'Track: hablale al agente de Crew desde el issue',
    pt: 'Track: converse com o agente do Crew pelo issue',
  },
  items: [
    {
      product: 'track',
      en: 'Each Crew task in an issue now opens its session right there: every round with its request, status and the agent output, live while it runs. Whoever started the task replies to the agent from the issue, and it continues on the same branch with the changes it already made. From the session you can also stop the agent, open the pull request or push new changes to it. Esc closes the session.',
      es: 'Cada tarea de Crew de un issue ahora abre su sesión ahí mismo: cada ronda con su pedido, su estado y la salida del agente, en vivo mientras corre. Quien empezó la tarea le responde al agente desde el issue, y sigue en la misma rama con los cambios que ya hizo. Desde la sesión también se detiene el agente, se abre el pull request o se le suben los cambios nuevos. Esc cierra la sesión.',
      pt: 'Cada tarefa do Crew de um issue agora abre a sua sessão ali mesmo: cada rodada com o pedido, o status e a saída do agente, ao vivo enquanto roda. Quem começou a tarefa responde ao agente pelo issue, e ele continua no mesmo branch com as mudanças que já fez. Pela sessão também dá para parar o agente, abrir o pull request ou enviar as mudanças novas para ele. Esc fecha a sessão.',
    },
  ],
} satisfies ChangelogEntry;
