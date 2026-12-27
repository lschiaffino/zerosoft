import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0648-crew-spend-limit',
  date: '2026-12-18',
  title: {
    en: 'Crew: what each task cost and a monthly spend limit',
    es: 'Crew: lo que costó cada tarea y un tope de gasto mensual',
    pt: 'Crew: quanto custou cada tarefa e um limite de gasto mensal',
  },
  items: [
    {
      product: 'crew',
      en: 'Each Crew task shows what it cost, and each round of follow-ups too, also in the agent session inside a Track issue. Crew settings show what the workspace\'s agents spent this month, and owners and admins can set a monthly limit in dollars: once it is reached, no new task or follow-up starts until next month or until the limit goes up, and tasks still waiting in the queue do not start. A Claude Code run starts with what is left of the limit and stops there. Codex reports only tokens, so its cost is an estimate and is marked as one. Deleting a task does not take its cost off the month.',
      es: 'Cada tarea de Crew muestra lo que costó, y también cada ronda de seguimientos, también en la sesión del agente dentro de un issue de Track. Los ajustes de Crew muestran lo que gastaron los agentes del workspace este mes, y dueñas y admins pueden poner un tope mensual en dólares: al llegar, no arranca ninguna tarea ni seguimiento nuevo hasta el mes que viene o hasta que se suba el tope, y las tareas que esperaban en la cola no arrancan. Una corrida de Claude Code arranca con lo que queda del tope y se corta ahí. Codex solo informa tokens, así que su costo es una estimación y se marca como tal. Borrar una tarea no le resta su costo al mes.',
      pt: 'Cada tarefa do Crew mostra quanto custou, e também cada rodada de acompanhamentos, inclusive na sessão do agente dentro de um issue do Track. As configurações do Crew mostram o que os agentes do workspace gastaram este mês, e donas e admins podem definir um limite mensal em dólares: ao chegar nele, nenhuma tarefa ou acompanhamento novo começa até o mês que vem ou até o limite subir, e as tarefas que esperavam na fila não começam. Uma execução do Claude Code começa com o que resta do limite e para ali. O Codex informa só tokens, então o custo dele é uma estimativa e aparece marcado como tal. Apagar uma tarefa não tira o custo dela do mês.',
    },
  ],
} satisfies ChangelogEntry;
