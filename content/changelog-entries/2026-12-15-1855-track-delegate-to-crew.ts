import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-15-1855-track-delegate-to-crew',
  date: '2026-12-15',
  title: {
    en: 'Track: delegate an issue to Crew',
    es: 'Track: delegale un issue a Crew',
    pt: 'Track: delegue um issue ao Crew',
  },
  items: [
    {
      product: 'track',
      en: 'The Agent property of an issue now lists your Crew repositories. Pick one and a Crew task starts right away with the identifier, title and description of the issue, without opening Crew. If nobody had the issue, it is assigned to you, and an issue in backlog, todo or triage moves to the first in progress status. While the task runs, the Agent property shows Crew and the repository. Starting from the issue menu does the same with the issue.',
      es: 'La propiedad Agente de un issue ahora lista tus repos de Crew. Elegís uno y arranca una tarea de Crew con el identificador, el título y la descripción del issue, sin abrir Crew. Si nadie tenía el issue, queda asignado a vos, y un issue en backlog, por hacer o triage pasa al primer estado en curso. Mientras la tarea corre, la propiedad Agente muestra Crew y el repo. Empezar desde el menú del issue hace lo mismo con el issue.',
      pt: 'A propriedade Agente de um issue agora lista os seus repositórios do Crew. Você escolhe um e uma tarefa do Crew começa na hora com o identificador, o título e a descrição do issue, sem abrir o Crew. Se ninguém tinha o issue, ele fica atribuído a você, e um issue em backlog, a fazer ou triagem passa para o primeiro status em andamento. Enquanto a tarefa roda, a propriedade Agente mostra Crew e o repositório. Começar pelo menu do issue faz o mesmo com o issue.',
    },
  ],
} satisfies ChangelogEntry;
