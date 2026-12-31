import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-2130-crew-next-new',
  date: '2026-12-30',
  title: {
    en: 'Crew: go from one new task to the next with N',
    es: 'Crew: pasá de una tarea nueva a la siguiente con N',
    pt: 'Crew: vá de uma tarefa nova para a próxima com N',
  },
  items: [
    {
      product: 'crew',
      en: 'In the task list, N opens the first task marked new. On a task, N or "Next new" opens the next one you haven\'t opened yet, in the order of your list, without going back to it. The button shows how many are left and goes away when there are none.',
      es: 'En la lista de tareas, N abre la primera marcada como nueva. En una tarea, N o "Siguiente nueva" abre la próxima que todavía no abriste, en el orden de tu lista, sin volver a ella. El botón muestra cuántas quedan y se va cuando no queda ninguna.',
      pt: 'Na lista de tarefas, N abre a primeira marcada como nova. Numa tarefa, N ou "Próxima nova" abre a próxima que você ainda não abriu, na ordem da sua lista, sem voltar para ela. O botão mostra quantas faltam e some quando não sobra nenhuma.',
    },
  ],
} satisfies ChangelogEntry;
