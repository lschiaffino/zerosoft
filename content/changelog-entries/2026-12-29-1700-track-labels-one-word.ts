import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-1700-track-labels-one-word',
  date: '2026-12-29',
  title: {
    en: 'Track: one word for labels in Spanish and Portuguese',
    es: 'Track: "etiquetas" en todas partes',
    pt: 'Track: "etiquetas" em todos os lugares',
  },
  items: [
    {
      product: 'track',
      en: 'In Spanish and Portuguese, Track said "Etiquetas" in filters and the issue sidebar but "Labels" in the new issue form, the command menu, settings and projects. It now says "etiquetas" everywhere.',
      es: 'Track decía "Etiquetas" en los filtros y en el costado del issue, pero "Labels" en el alta de issues, el menú de comandos, los ajustes y los proyectos. Ahora dice "etiquetas" en todas partes.',
      pt: 'O Track dizia "Etiquetas" nos filtros e na lateral do issue, mas "Labels" na criação de issues, no menu de comandos, nas configurações e nos projetos. Agora diz "etiquetas" em todos os lugares.',
    },
  ],
} satisfies ChangelogEntry;
