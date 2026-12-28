import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1349-lines-groups-num-align',
  date: '2026-12-13',
  title: {
    en: 'Lines: the Members column lines up with its numbers',
    es: 'Lines: la columna Miembros queda alineada con sus números',
    pt: 'Lines: a coluna Membros fica alinhada com os números',
  },
  items: [
    {
      product: 'groups',
      en: 'In Groups, the Members title ended a little to the left of the numbers below it. Now it ends on the same edge, and the sort arrow shows to the left of the title, in every look.',
      es: 'En Grupos, el título Miembros terminaba un poco a la izquierda de los números de abajo. Ahora termina en el mismo borde, y la flecha del orden aparece a la izquierda del título, en todos los aspectos.',
      pt: 'Em Grupos, o título Membros terminava um pouco à esquerda dos números abaixo. Agora termina na mesma borda, e a seta da ordenação aparece à esquerda do título, em todos os visuais.',
    },
  ],
} satisfies ChangelogEntry;
