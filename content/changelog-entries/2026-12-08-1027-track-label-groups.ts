import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-1027-track-label-groups',
  date: '2026-12-08',
  title: {
    en: 'Track: label groups take one label per issue, or several if you choose',
    es: 'Track: los grupos de labels llevan un label por issue, o varios si lo elegís',
    pt: 'Track: os grupos de labels levam um label por issue, ou vários se você escolher',
  },
  items: [
    {
      product: 'track',
      en: 'Label groups now work like Linear\'s. The label menu (L) and the label pickers show each label with its group in front, like "Type › Bug", and the group itself is no longer offered as a label. An issue takes one label from each group: picking "Feature" removes "Bug". In the team or workspace label settings, turn on "Several per issue" on a group to let it take more than one. Bulk edits follow the same rule. Issues that already had two labels from one group keep them until a label from that group is added.',
      es: 'Los grupos de labels ahora funcionan como en Linear. El menú de labels (L) y los selectores muestran cada label con su grupo delante, como "Type › Bug", y el grupo ya no se ofrece como label. Un issue lleva un label de cada grupo: elegir "Feature" saca "Bug". En los ajustes de labels del team o del workspace, prendé "Varios por issue" en un grupo para que admita más de uno. La edición masiva sigue la misma regla. Los issues que ya tenían dos labels de un grupo los conservan hasta que se les suma un label de ese grupo.',
      pt: 'Os grupos de labels agora funcionam como no Linear. O menu de labels (L) e os seletores mostram cada label com o grupo na frente, como "Type › Bug", e o grupo não é mais oferecido como label. Um issue leva um label de cada grupo: escolher "Feature" tira "Bug". Nos ajustes de labels do team ou do workspace, ligue "Vários por issue" em um grupo para que ele aceite mais de um. A edição em massa segue a mesma regra. Os issues que já tinham dois labels de um grupo os mantêm até receberem um label desse grupo.',
    },
  ],
} satisfies ChangelogEntry;
