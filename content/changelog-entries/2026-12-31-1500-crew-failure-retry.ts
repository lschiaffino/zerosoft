import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1500-crew-failure-retry',
  date: '2026-12-31',
  title: {
    en: 'Crew: a failed task tells you what to do next',
    es: 'Crew: una tarea que falló te dice qué hacer',
    pt: 'Crew: uma tarefa que falhou diz o que fazer em seguida',
  },
  items: [
    {
      product: 'crew',
      en: 'When a task fails, the error now comes with what to do. If the cause is in your setup (the repository environment, the model keys, the spend limit or the GitHub token), a button takes you there. If the agent stopped with an error, a button opens the terminal. "Try again" runs the failed round again in the same task and branch, starting from what earlier rounds left, and keeps anything you had typed for the next follow-up. "Run again" still starts a fresh task.',
      es: 'Cuando una tarea falla, el error ahora viene con qué hacer. Si la causa está en tu configuración (el entorno del repo, las claves del modelo, el tope de gasto o el token de GitHub), un botón te lleva ahí. Si el agente frenó con un error, un botón abre la terminal. "Volver a intentar" corre la ronda que falló de nuevo en la misma tarea y rama, desde lo que dejaron las rondas anteriores, y conserva lo que tenías escrito para el próximo seguimiento. "Correr de nuevo" sigue arrancando una tarea nueva.',
      pt: 'Quando uma tarefa falha, o erro agora vem com o que fazer. Se a causa está na sua configuração (o ambiente do repositório, as chaves do modelo, o limite de gasto ou o token do GitHub), um botão leva você até lá. Se o agente parou com um erro, um botão abre o terminal. "Tentar de novo" roda a rodada que falhou outra vez na mesma tarefa e branch, a partir do que as rodadas anteriores deixaram, e mantém o que você tinha escrito para a próxima continuação. "Rodar de novo" continua começando uma tarefa nova.',
    },
  ],
} satisfies ChangelogEntry;
