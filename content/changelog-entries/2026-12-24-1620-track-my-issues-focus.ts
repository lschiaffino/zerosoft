import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1620-track-my-issues-focus',
  date: '2026-12-24',
  title: {
    en: 'Track: My issues opens in focus order',
    es: 'Track: Mis issues abre en orden de foco',
    pt: 'Track: Meus issues abre em ordem de foco',
  },
  items: [
    {
      product: 'track',
      en: 'My issues › Assigned now opens grouped by focus, as in Linear: Urgent first, then issues on an SLA, issues that block other issues, the current cycle, other active issues, Backlog and Completed. Inside each group, started issues come first and then the highest priority. Only the groups that apply show up. Focus is a grouping in Display, so you can still switch to status, team, project or any other; if you had already picked a grouping, it stays as you left it.',
      es: 'Mis issues › Assigned ahora abre agrupado por foco, como en Linear: primero Urgente, después los issues con SLA, los que bloquean a otros issues, el cycle en curso, los otros activos, Backlog y Terminados. Dentro de cada grupo va primero lo empezado y después lo de mayor prioridad. Solo aparecen los grupos que corresponden. Foco es un agrupado de Display, así que podés pasar a status, team, project o cualquier otro; si ya habías elegido un agrupado, queda como lo dejaste.',
      pt: 'Meus issues › Assigned agora abre agrupado por foco, como no Linear: primeiro Urgente, depois os issues com SLA, os que bloqueiam outros issues, o cycle em andamento, os outros ativos, Backlog e Concluídos. Dentro de cada grupo vem primeiro o que foi iniciado e depois o de maior prioridade. Só aparecem os grupos que se aplicam. Foco é um agrupamento do Display, então você pode mudar para status, team, project ou qualquer outro; se você já tinha escolhido um agrupamento, ele fica como você deixou.',
    },
    {
      product: 'track',
      en: 'On the phone, each row of an issue list now shows the priority and the issue ID next to the status and the title.',
      es: 'En el teléfono, cada fila de una lista de issues ahora muestra la prioridad y el ID del issue junto al estado y el título.',
      pt: 'No celular, cada linha de uma lista de issues agora mostra a prioridade e o ID do issue junto ao status e ao título.',
    },
  ],
} satisfies ChangelogEntry;
