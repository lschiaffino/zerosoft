import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-1130-track-completed-past-week',
  date: '2027-01-02',
  title: {
    en: 'Track: "Completed issues: Past week" shows what was finished this week, not what was edited',
    es: 'Track: "Issues terminados: Última semana" muestra lo que se terminó esta semana, no lo que se editó',
    pt: 'Track: "Issues concluídos: Última semana" mostra o que foi concluído nesta semana, não o que foi editado',
  },
  items: [
    {
      product: 'track',
      en: 'With Display › Completed issues › Past week, a list or board now shows the issues completed or cancelled in the last 7 days, counted from when they moved to that status. Before, it counted from the last edit, so an issue closed a month ago came back when someone changed its priority or labels, or reordered the sub-issues of its parent.',
      es: 'Con Mostrar › Issues terminados › Última semana, una lista o tablero ahora muestra los issues terminados o cancelados en los últimos 7 días, contando desde que pasaron a ese estado. Antes contaba desde la última edición, así que un issue cerrado hace un mes volvía si alguien le cambiaba la prioridad o los labels, o reordenaba los sub-issues de su padre.',
      pt: 'Com Exibir › Issues concluídos › Última semana, uma lista ou quadro agora mostra os issues concluídos ou cancelados nos últimos 7 dias, contando desde que passaram para esse status. Antes contava desde a última edição, então um issue fechado há um mês voltava se alguém mudava a prioridade ou os labels, ou reordenava os sub-issues do pai.',
    },
  ],
} satisfies ChangelogEntry;
