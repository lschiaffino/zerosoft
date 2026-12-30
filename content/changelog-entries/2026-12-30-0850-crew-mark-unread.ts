import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0850-crew-mark-unread',
  date: '2026-12-30',
  title: {
    en: 'Crew: mark a task as unread to come back to it',
    es: 'Crew: marcá una tarea como no leída para volver a ella',
    pt: 'Crew: marque uma tarefa como não lida para voltar a ela',
  },
  items: [
    {
      product: 'crew',
      en: 'On a finished task of yours, "Mark as unread" (or Shift+U) takes you back to the task list with the task marked new again, even if it finished before your first visit. Opening it clears the mark. In the list, select several tasks to mark them as unread or as read at once. Like the other marks, this lives in your browser.',
      es: 'En una tarea tuya terminada, "Marcar como no leída" (o Shift+U) te lleva a la lista de tareas con la tarea marcada como nueva otra vez, aunque haya terminado antes de tu primera visita. Al abrirla se va la marca. En la lista, elegí varias tareas para marcarlas como no leídas o como leídas de una vez. Como las otras marcas, vive en tu navegador.',
      pt: 'Numa tarefa sua terminada, "Marcar como não lida" (ou Shift+U) leva você de volta à lista de tarefas com a tarefa marcada como nova de novo, mesmo que tenha terminado antes da sua primeira visita. Ao abrir, a marca some. Na lista, selecione várias tarefas para marcá-las como não lidas ou como lidas de uma vez. Como as outras marcas, fica no seu navegador.',
    },
  ],
} satisfies ChangelogEntry;
