import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-1215-crew-run-again',
  date: '2026-12-14',
  title: {
    en: 'Crew: run a task again',
    es: 'Crew: correr una tarea de nuevo',
    pt: 'Crew: rodar uma tarefa de novo',
  },
  items: [
    {
      product: 'crew',
      en: 'A finished, failed or canceled task now has a Run again button. It starts a new task with the same prompt, repository, base branch and agent, in its own VM and its own crew/ branch, and opens it. Handy when an agent got it wrong and you want a second try, or to compare two runs of the same request. The first task and its branch stay as they were. Crew is still in internal preview.',
      es: 'Una tarea terminada, con error o cancelada ahora tiene un botón Correr de nuevo. Arranca una tarea nueva con el mismo pedido, repositorio, rama base y agente, en su propia VM y su propia rama crew/, y la abre. Sirve cuando el agente se equivocó y querés un segundo intento, o para comparar dos corridas del mismo pedido. La primera tarea y su rama quedan como estaban. Crew sigue en vista previa interna.',
      pt: 'Uma tarefa concluída, com erro ou cancelada agora tem um botão Rodar de novo. Ele inicia uma tarefa nova com o mesmo pedido, repositório, branch base e agente, na sua própria VM e no seu próprio branch crew/, e a abre. Serve quando o agente errou e você quer uma segunda tentativa, ou para comparar duas execuções do mesmo pedido. A primeira tarefa e seu branch ficam como estavam. O Crew continua em prévia interna.',
    },
  ],
} satisfies ChangelogEntry;
