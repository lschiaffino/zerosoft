import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1400-crew-archive-tasks',
  date: '2026-12-28',
  title: {
    en: 'Crew: archive the tasks you are done with',
    es: 'Crew: archivá las tareas que ya terminaste',
    pt: 'Crew: arquive as tarefas que você já terminou',
  },
  items: [
    {
      product: 'crew',
      en: 'A finished task can be archived from the button at the end of its row or from the task page. It leaves All and Finished and goes to a new Archived view, with its output, changes and pull request intact. Unarchive brings it back, and sending it a follow-up does too. Only whoever created the task can archive it; a task that is still running can\'t be archived.',
      es: 'Una tarea terminada se archiva con el botón al final de su fila o desde la página de la tarea. Sale de Todas y Terminadas y pasa a una vista nueva, Archivadas, con su salida, sus cambios y su pull request intactos. Desarchivar la trae de vuelta, y mandarle un seguimiento también. Solo quien creó la tarea la puede archivar; una tarea que todavía corre no se archiva.',
      pt: 'Uma tarefa terminada pode ser arquivada pelo botão no fim da linha ou pela página da tarefa. Ela sai de Todas e Terminadas e vai para uma nova visão, Arquivadas, com a saída, as alterações e o pull request intactos. Desarquivar traz de volta, e mandar um acompanhamento também. Só quem criou a tarefa pode arquivá-la; uma tarefa que ainda está rodando não pode ser arquivada.',
    },
  ],
} satisfies ChangelogEntry;
