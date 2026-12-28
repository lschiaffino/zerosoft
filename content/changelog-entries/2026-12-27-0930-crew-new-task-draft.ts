import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0930-crew-new-task-draft',
  date: '2026-12-27',
  title: {
    en: 'Crew: closing the new task dialog keeps what you wrote',
    es: 'Crew: cerrar el diálogo de tarea nueva no borra lo que escribiste',
    pt: 'Crew: fechar a caixa de nova tarefa mantém o que você escreveu',
  },
  items: [
    {
      product: 'crew',
      en: 'If you close the new task dialog without starting it, with Esc, Cancel or a click outside, the prompt, title, base branch, agent, model and GitHub issue are there when you open it again. They stay until you start the task or leave the page, and are never saved in your browser.',
      es: 'Si cerrás el diálogo de tarea nueva sin arrancarla, con Esc, Cancelar o un clic afuera, el pedido, el título, la rama base, el agente, el modelo y el issue de GitHub están ahí cuando lo volvés a abrir. Quedan hasta que arrancás la tarea o salís de la página, y nunca se guardan en tu navegador.',
      pt: 'Se você fechar a caixa de nova tarefa sem iniciá-la, com Esc, Cancelar ou um clique fora, o pedido, o título, a branch base, o agente, o modelo e a issue do GitHub estão lá quando você abrir de novo. Ficam até você iniciar a tarefa ou sair da página, e nunca são salvos no seu navegador.',
    },
  ],
} satisfies ChangelogEntry;
