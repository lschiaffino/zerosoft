import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-2234-crew-task-notices',
  date: '2026-12-19',
  title: {
    en: 'Crew: a notice when a task is ready or fails',
    es: 'Crew: un aviso cuando una tarea está lista o falla',
    pt: 'Crew: um aviso quando uma tarefa fica pronta ou falha',
  },
  items: [
    {
      product: 'crew',
      en: 'When one of your Crew tasks finishes, a notice arrives in the zerosoft inbox (the bell) with the task title, the repository and a link to open it. A task that fails before it starts, for example because the monthly spend limit was reached, also sends one. Each follow-up sends a new notice when it finishes, and canceling sends none. If you turned on browser notifications in Lines, Talk or Inbox, it shows up there too. Only you get it, even when the task is shared. In Crew settings, under Notifications, choose when: when a task is ready or fails, only when it fails, or never. Settings, Notifications links there.',
      es: 'Cuando una tarea tuya de Crew termina, te llega un aviso a la bandeja de zerosoft (la campana) con el título de la tarea, el repositorio y el link para abrirla. Una tarea que falla antes de arrancar, por ejemplo porque se llegó al tope de gasto del mes, también avisa. Cada seguimiento vuelve a avisar cuando termina, y cancelar no avisa. Si prendiste los avisos del navegador en Lines, Talk o Inbox, también aparece ahí. Te llega solo a vos, aunque la tarea esté compartida. En los ajustes de Crew, en Avisos, elegís cuándo: cuando está lista o falla, solo cuando falla, o nunca. Ajustes, Avisos lleva ahí.',
      pt: 'Quando uma tarefa sua do Crew termina, chega um aviso na caixa de entrada do zerosoft (o sino) com o título da tarefa, o repositório e o link para abri-la. Uma tarefa que falha antes de começar, por exemplo porque o limite de gasto do mês foi atingido, também avisa. Cada acompanhamento avisa de novo quando termina, e cancelar não avisa. Se você ativou os avisos do navegador no Lines, Talk ou Inbox, ele também aparece lá. Só você recebe, mesmo que a tarefa esteja compartilhada. Nos ajustes do Crew, em Avisos, você escolhe quando: quando fica pronta ou falha, só quando falha, ou nunca. Ajustes, Avisos leva até lá.',
    },
  ],
} satisfies ChangelogEntry;
