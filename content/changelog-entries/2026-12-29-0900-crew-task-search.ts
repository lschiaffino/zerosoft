import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0900-crew-task-search',
  date: '2026-12-29',
  title: {
    en: 'Crew: ⌘K finds a task by what you asked for, with or without accents',
    es: 'Crew: ⌘K encuentra una tarea por lo que le pediste, con o sin acentos',
    pt: 'Crew: ⌘K encontra uma tarefa pelo que você pediu, com ou sem acento',
  },
  items: [
    {
      product: 'crew',
      en: 'Searching for a Crew task in ⌘K used to match only the exact text of its title, repository or branch, so "migracion" missed "Migración" and "login safari" missed "Fix Safari login". Now every word you type has to appear somewhere in the task, in any order: title, repository, branch, the request or the latest follow-up. Accents and capitals don\'t matter, #123 finds the task whose pull request or GitHub issue is number 123, and tasks that match in the title come first. You still only find your own tasks and the ones shared with you.',
      es: 'Buscar una tarea de Crew en ⌘K solo encontraba el texto exacto del título, el repositorio o la rama, así que "migracion" no encontraba "Migración" y "login safari" no encontraba "Fix Safari login". Ahora cada palabra que escribís tiene que estar en alguna parte de la tarea, en cualquier orden: título, repositorio, rama, el pedido o el último seguimiento. Los acentos y las mayúsculas no importan, #123 encuentra la tarea cuyo pull request o issue de GitHub es el 123, y las que coinciden en el título van primero. Seguís encontrando solo tus tareas y las que te compartieron.',
      pt: 'Buscar uma tarefa do Crew no ⌘K só achava o texto exato do título, do repositório ou do branch, então "migracao" não achava "Migração" e "login safari" não achava "Fix Safari login". Agora cada palavra que você digita precisa estar em alguma parte da tarefa, em qualquer ordem: título, repositório, branch, o pedido ou o último acompanhamento. Acentos e maiúsculas não importam, #123 encontra a tarefa cujo pull request ou issue do GitHub é o 123, e as que coincidem no título vêm primeiro. Você continua encontrando só as suas tarefas e as que foram compartilhadas com você.',
    },
  ],
} satisfies ChangelogEntry;
