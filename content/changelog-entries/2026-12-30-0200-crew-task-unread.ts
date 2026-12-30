import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0200-crew-task-unread',
  date: '2026-12-30',
  title: {
    en: 'Crew: see which tasks finished since you last looked',
    es: 'Crew: mirá qué tareas terminaron desde la última vez que entraste',
    pt: 'Crew: veja quais tarefas terminaram desde a última vez que você olhou',
  },
  items: [
    {
      product: 'crew',
      en: 'In the task list, a task of yours that finished, failed or was canceled after you last opened it gets a small square and a bolder title. Opening it clears the mark, and a follow-up that finishes brings it back. "Mark as seen" clears every marked task the list shows. The marks live in your browser, and tasks that finished before your first visit stay unmarked.',
      es: 'En la lista de tareas, una tarea tuya que terminó, falló o se canceló después de la última vez que la abriste lleva un cuadradito y el título más marcado. Al abrirla se va la marca, y vuelve cuando termina un seguimiento. "Marcar como vistas" limpia todas las marcadas que muestra la lista. Las marcas viven en tu navegador, y lo que terminó antes de tu primera visita no se marca.',
      pt: 'Na lista de tarefas, uma tarefa sua que terminou, falhou ou foi cancelada depois da última vez que você a abriu ganha um quadradinho e o título mais forte. Ao abrir, a marca some, e volta quando um acompanhamento termina. "Marcar como vistas" limpa todas as marcadas que a lista mostra. As marcas ficam no seu navegador, e o que terminou antes da sua primeira visita não é marcado.',
    },
  ],
} satisfies ChangelogEntry;
