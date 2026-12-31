import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1800-track-proyectos-one-word',
  date: '2026-12-29',
  title: {
    en: 'Track: one word for projects in Spanish and Portuguese',
    es: 'Track: "proyectos" en todas partes',
    pt: 'Track: "projetos" e "equipes" em todos os lugares',
  },
  items: [
    {
      product: 'track',
      en: 'In Spanish and Portuguese, the sidebar said "Proyectos"/"Projetos" while filters, the move menu, project pages, dependencies, statuses and the importer said "project". It now uses the local word everywhere. In Portuguese, screens that said "time" for a team now say "equipe" like the rest.',
      es: 'El sidebar decía "Proyectos", pero los filtros, el menú para mover issues, la página del proyecto, las dependencias, los estados y el importador decían "project". Ahora dice "proyecto" en todas partes.',
      pt: 'A barra lateral dizia "Projetos", mas os filtros, o menu para mover issues, a página do projeto, as dependências, os status e o importador diziam "project". Agora diz "projeto" em todos os lugares. E as telas que diziam "time" agora dizem "equipe", como o resto.',
    },
  ],
} satisfies ChangelogEntry;
