import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1720-track-ciclos-one-word',
  date: '2026-12-29',
  title: {
    en: 'Track: one word for cycles in Spanish and Portuguese',
    es: 'Track: "ciclos" en todas partes',
    pt: 'Track: "ciclos" em todos os lugares',
  },
  items: [
    {
      product: 'track',
      en: 'In Spanish and Portuguese, the sidebar listed "Ciclos" under More and "Cycles" under each team, and the cycle pages, filters and command menu said "cycle". It now says "ciclo" everywhere. The cycle time measure keeps its name, next to lead time.',
      es: 'El sidebar decía "Ciclos" en Más y "Cycles" en cada equipo, y las páginas de ciclos, los filtros y el menú de comandos decían "cycle". Ahora dice "ciclo" en todas partes. La medida cycle time queda con su nombre, al lado de lead time.',
      pt: 'A barra lateral dizia "Ciclos" em Mais e "Cycles" em cada equipe, e as páginas de ciclos, os filtros e o menu de comandos diziam "cycle". Agora diz "ciclo" em todos os lugares. A medida cycle time mantém o nome, ao lado de lead time.',
    },
  ],
} satisfies ChangelogEntry;
