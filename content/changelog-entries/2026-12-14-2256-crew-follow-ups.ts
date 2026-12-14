import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2256-crew-follow-ups',
  date: '2026-12-14',
  title: {
    en: 'Crew: keep going with the agent on the same task and branch',
    es: 'Crew: seguí con el agente en la misma tarea y la misma rama',
    pt: 'Crew: continue com o agente na mesma tarefa e no mesmo branch',
  },
  items: [
    {
      product: 'crew',
      en: 'When a task finishes, write what else you want under the terminal and send it. The agent picks up on the same crew/ branch, in a new VM, with the changes it already made and your earlier requests. The Changes tab shows everything together, and Requests lists each round with its own output. If the pull request is already open, Push changes to PR adds the new work as another commit, and Crew never overwrites commits someone pushed to that branch by hand.',
      es: 'Cuando una tarea termina, escribí debajo de la terminal qué más querés y mandalo. El agente retoma en la misma rama crew/, en una VM nueva, con los cambios que ya hizo y tus pedidos anteriores. La pestaña Cambios muestra todo junto, y Pedidos lista cada ronda con su propia salida. Si el pull request ya está abierto, Subir cambios al PR agrega lo nuevo como otro commit, y Crew nunca pisa commits que alguien subió a mano a esa rama.',
      pt: 'Quando uma tarefa termina, escreva embaixo do terminal o que mais você quer e envie. O agente retoma no mesmo branch crew/, numa VM nova, com as mudanças que já fez e seus pedidos anteriores. A aba Alterações mostra tudo junto, e Pedidos lista cada rodada com a sua saída. Se o pull request já estiver aberto, Enviar mudanças ao PR adiciona o novo trabalho como outro commit, e o Crew nunca sobrescreve commits que alguém enviou à mão para esse branch.',
    },
  ],
} satisfies ChangelogEntry;
