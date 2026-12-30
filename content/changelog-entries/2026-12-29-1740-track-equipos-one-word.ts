import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1740-track-equipos-one-word',
  date: '2026-12-29',
  title: {
    en: 'Track: one word for teams in Spanish and Portuguese',
    es: 'Track: "equipos" en todas partes',
    pt: 'Track: "equipes" em todos os lugares',
  },
  items: [
    {
      product: 'track',
      en: 'In Spanish and Portuguese, the sidebar said "equipos"/"equipes" while filters, releases, the move menu, email intake, access and project settings said "team". It now uses the local word everywhere. Microsoft Teams keeps its name.',
      es: 'El sidebar decía "Tus equipos", pero los filtros, los releases, el menú para mover issues, la entrada por email, el acceso y los proyectos decían "team". Ahora dice "equipo" en todas partes. Microsoft Teams queda con su nombre.',
      pt: 'A barra lateral dizia "equipes", mas os filtros, os releases, o menu para mover issues, a entrada por email, o acesso e os projetos diziam "team". Agora diz "equipe" em todos os lugares. O Microsoft Teams mantém o nome.',
    },
  ],
} satisfies ChangelogEntry;
