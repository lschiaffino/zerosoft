import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0517-track-subteam-issues',
  date: '2026-12-14',
  title: {
    en: 'Track: a parent team lists the issues of its sub-teams',
    es: 'Track: un team padre lista los issues de sus sub-teams',
    pt: 'Track: um time pai lista os issues dos seus sub-times',
  },
  items: [
    {
      product: 'track',
      en: 'The issues of a team that has sub-teams now include those of its sub-teams at every level, as in Linear: in the list, the board, the calendar and the timeline, with the All, Active and Backlog tabs and every filter. You can group by team and show the Team column. Display › Sub-team issues turns it off for that view. Private sub-teams only add their issues for their members.',
      es: 'Los issues de un team con sub-teams ahora suman los de sus sub-teams de todos los niveles, como en Linear: en la lista, el tablero, el calendario y el cronograma, con las pestañas Todos, Activos y Backlog y todos los filtros. Se puede agrupar por team y mostrar la columna Team. Display › Issues de sub-teams lo apaga para esa vista. Un sub-team privado solo suma sus issues para sus miembros.',
      pt: 'Os issues de um time com sub-times agora incluem os dos seus sub-times de todos os níveis, como no Linear: na lista, no quadro, no calendário e no cronograma, com as abas Todos, Ativos e Backlog e todos os filtros. Dá para agrupar por time e mostrar a coluna Time. Display › Issues de sub-times desliga isso nessa visualização. Um sub-time privado só inclui seus issues para os seus membros.',
    },
  ],
} satisfies ChangelogEntry;
