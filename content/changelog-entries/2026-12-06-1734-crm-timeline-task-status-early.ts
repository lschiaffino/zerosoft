import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-crm-timeline-task-status-early',
  date: '2026-12-06',
  title: {
    en: 'CRM: the task status you pick in a record timeline is saved right away',
    es: 'CRM: el estado de tarea que elegís en el timeline de una ficha se guarda en el momento',
    pt: 'CRM: o status de tarefa que você escolhe na linha do tempo de um registro é salvo na hora',
  },
  items: [
    {
      product: 'crm',
      en: 'If you changed a task status in the activity timeline of a contact, company or deal while the page was still loading, the change was dropped and the task kept its old status. The status menu now stays disabled until the timeline is ready, and the timeline no longer rebuilds every card when it sorts them into Upcoming and months.',
      es: 'Si cambiabas el estado de una tarea en el timeline de actividad de un contacto, una empresa o un deal mientras la página terminaba de cargar, el cambio se perdía y la tarea quedaba con el estado anterior. Ahora el selector de estado espera deshabilitado hasta que el timeline está listo, y el timeline ya no rehace todas las tarjetas cuando las ordena en Próximas y meses.',
      pt: 'Se você mudava o status de uma tarefa na linha do tempo de atividade de um contato, uma empresa ou um negócio enquanto a página terminava de carregar, a mudança se perdia e a tarefa ficava com o status anterior. Agora o seletor de status fica desabilitado até a linha do tempo estar pronta, e a linha do tempo não refaz mais todos os cartões ao organizá-los em Próximas e meses.',
    },
  ],
} satisfies ChangelogEntry;
