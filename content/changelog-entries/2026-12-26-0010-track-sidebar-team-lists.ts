import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0010-track-sidebar-team-lists',
  date: '2026-12-26',
  title: {
    en: 'Track: the sidebar marks one place at a time',
    es: 'Track: el sidebar marca un solo lugar a la vez',
    pt: 'Track: o sidebar marca um só lugar por vez',
  },
  items: [
    {
      product: 'track',
      en: 'Opening Cycles or Projects of a team from the sidebar used to highlight two entries: the one of the team and the workspace list. Now only the entry of that team is highlighted.',
      es: 'Al abrir Cycles o Projects de un team desde el sidebar quedaban marcadas dos entradas: la del team y la lista del workspace. Ahora se marca solo la del team.',
      pt: 'Ao abrir Cycles ou Projects de um team pelo sidebar, duas entradas ficavam marcadas: a do team e a lista do workspace. Agora só a do team fica marcada.',
    },
  ],
} satisfies ChangelogEntry;
