import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2240-crew-flow-scheduled',
  date: '2026-12-24',
  title: {
    en: 'Crew: scheduled and triggered tasks from Flow',
    es: 'Crew: tareas programadas y por evento desde Flow',
    pt: 'Crew: tarefas agendadas e por evento a partir do Flow',
  },
  items: [
    {
      product: 'crew',
      en: 'Flow has a new step, Crew: start a task. Pick one of your repositories, write what the agent should do (with variables from the trigger), and choose the agent and its model. With the Schedule trigger it runs on its own, for example every morning at 9; with any other trigger, when something happens. The task is the same as one created in Crew: its own VM and branch, private to you, with the same limits and the notice when it ends. It runs as the person who last edited the flow, with their repositories, and never as the workspace owner.',
      es: 'Flow tiene un paso nuevo, Crew: empezar una tarea. Elegís uno de tus repos, escribís qué tiene que hacer el agente (con variables del disparador) y elegís el agente y su modelo. Con el disparador Programado corre solo, por ejemplo todas las mañanas a las 9; con cualquier otro disparador, cuando pasa algo. La tarea es igual a una creada en Crew: su propia VM y su rama, privada tuya, con los mismos topes y el aviso cuando termina. Corre como quien editó el flow por última vez, con sus repos, y nunca como la dueña del workspace.',
      pt: 'O Flow tem um passo novo, Crew: iniciar uma tarefa. Você escolhe um dos seus repositórios, escreve o que o agente deve fazer (com variáveis do gatilho) e escolhe o agente e o modelo. Com o gatilho Agendado roda sozinho, por exemplo toda manhã às 9; com qualquer outro gatilho, quando algo acontece. A tarefa é igual a uma criada no Crew: a própria VM e o próprio branch, privada sua, com os mesmos limites e o aviso quando termina. Roda como quem editou o flow por último, com os repositórios dessa pessoa, e nunca como a dona do workspace.',
    },
  ],
} satisfies ChangelogEntry;
