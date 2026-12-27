import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0841-crm-tasks-live',
  date: '2026-12-23',
  title: {
    en: 'CRM: the task list updates on its own',
    es: 'CRM: la lista de tareas se actualiza sola',
    pt: 'CRM: a lista de tarefas se atualiza sozinha',
  },
  items: [
    {
      product: 'crm',
      en: 'With CRM › Tasks open, a task a teammate creates shows up within a few seconds, and one they complete, reassign or edit changes in place, without reloading. Only tasks you can see count: one on a record outside your access never triggers a refresh.',
      es: 'Con CRM › Tareas abierto, una tarea que crea un compañero aparece en unos segundos, y una que completa, reasigna o edita cambia en su lugar, sin recargar. Solo cuentan las tareas que ves: una de un registro fuera de tu acceso nunca provoca una actualización.',
      pt: 'Com CRM › Tarefas aberto, uma tarefa que um colega cria aparece em poucos segundos, e uma que ele conclui, reatribui ou edita muda no lugar, sem recarregar. Só contam as tarefas que você vê: uma de um registro fora do seu acesso nunca provoca uma atualização.',
    },
  ],
} satisfies ChangelogEntry;
