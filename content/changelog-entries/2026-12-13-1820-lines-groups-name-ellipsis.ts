import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1820-lines-groups-name-ellipsis',
  date: '2026-12-13',
  title: {
    en: 'Lines: long group names end in "…" in the Groups table',
    es: 'Lines: los nombres de grupo largos terminan en "…" en la tabla de Grupos',
    pt: 'Lines: nomes de grupo longos terminam em "…" na tabela de Grupos',
  },
  items: [
    {
      product: 'groups',
      en: 'In Groups, a long group name was cut off sharply at the edge of its column. Now it ends in "…" and the full name shows when you hover it, in every look.',
      es: 'En Grupos, un nombre de grupo largo se cortaba seco en el borde de su columna. Ahora termina en "…" y el nombre completo aparece al pasar el mouse, en todos los aspectos.',
      pt: 'Em Grupos, um nome de grupo longo era cortado seco na borda da coluna. Agora termina em "…" e o nome completo aparece ao passar o mouse, em todos os visuais.',
    },
  ],
} satisfies ChangelogEntry;
