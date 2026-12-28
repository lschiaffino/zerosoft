import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-0608-track-milestone-anchored-dependencies',
  date: '2026-12-19',
  title: {
    en: 'Track: project dependencies anchored to a milestone',
    es: 'Track: dependencias entre projects ancladas a un milestone',
    pt: 'Track: dependências entre projects ancoradas a um milestone',
  },
  items: [
    {
      product: 'track',
      en: 'A dependency between projects can now be anchored to a milestone on either side, as in Linear: the diamond next to each dependency on the project page opens two selectors, one for the milestone the blocking project has to reach instead of its end, and one for the milestone of the blocked project it has to come before instead of its start. The date warning and the red line on the roadmap use those milestone dates, and the roadmap line starts and ends at the milestone diamonds. Deleting a milestone puts the dependency back on the whole project, and the Linear import keeps the milestone a dependency was anchored to.',
      es: 'Una dependencia entre projects ahora se puede anclar a un milestone de cualquiera de las dos puntas, como en Linear: el rombo junto a cada dependencia en la página del project abre dos selectores, uno para el milestone al que tiene que llegar el project que bloquea en lugar de su final, y otro para el milestone del bloqueado antes del cual tiene que estar en lugar de su inicio. El aviso de fechas y la línea roja del roadmap usan las fechas de esos milestones, y la línea del roadmap sale y llega a los rombos de los milestones. Borrar un milestone devuelve la dependencia al project entero, y el import de Linear conserva el milestone al que estaba anclada.',
      pt: 'Uma dependência entre projects agora pode ser ancorada a um milestone de qualquer uma das pontas, como no Linear: o losango ao lado de cada dependência na página do project abre dois seletores, um para o milestone que o project que bloqueia precisa alcançar em vez do seu fim, e outro para o milestone do bloqueado antes do qual ele precisa estar em vez do seu início. O aviso de datas e a linha vermelha do roadmap usam as datas desses milestones, e a linha do roadmap sai e chega nos losangos dos milestones. Excluir um milestone devolve a dependência ao project inteiro, e a importação do Linear mantém o milestone ao qual ela estava ancorada.',
    },
  ],
} satisfies ChangelogEntry;
