import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1340-track-pulse-feeds',
  date: '2026-12-05',
  title: {
    en: 'Track: your own feeds in Updates',
    es: 'Track: feeds propios en Updates',
    pt: 'Track: feeds próprios em Updates',
  },
  items: [
    {
      product: 'track',
      en: 'In Track › Updates, the + next to the tabs creates a feed of your own: pick teams, projects and initiatives, and it shows only their updates (a team brings in its projects, an initiative brings in its own updates and those of its projects). Each feed is a tab you can rename, change or delete, it is only yours, and only what you can see shows up in it.',
      es: 'En Track › Updates, el + al lado de las pestañas crea un feed propio: elegís equipos, projects e iniciativas y muestra solo sus updates (un equipo trae sus projects; una iniciativa, sus updates y los de sus projects). Cada feed es una pestaña que podés renombrar, cambiar o borrar, es solo tuyo y en él aparece solo lo que podés ver.',
      pt: 'Em Track › Updates, o + ao lado das abas cria um feed próprio: você escolhe equipes, projects e iniciativas e ele mostra só os updates deles (uma equipe traz seus projects; uma iniciativa, seus updates e os dos seus projects). Cada feed é uma aba que você pode renomear, mudar ou apagar, é só seu e nele aparece só o que você pode ver.',
    },
  ],
} satisfies ChangelogEntry;
