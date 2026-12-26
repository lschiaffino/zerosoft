import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2350-track-audit-private-teams',
  date: '2026-12-25',
  title: {
    en: 'Track: the audit log keeps private teams private',
    es: 'Track: el audit log respeta los teams privados',
    pt: 'Track: o audit log respeita os teams privados',
  },
  items: [
    {
      product: 'track',
      en: 'In Track › Settings › Audit log, an admin who is not a member of a private team no longer sees entries about that team: its creation, renames, visibility changes and who joined or left. Its issues and comments were already hidden. Members of the team see everything, as before.',
      es: 'En Track › Ajustes › Audit log, un admin que no es parte de un team privado ya no ve las entradas de ese team: su creación, los cambios de nombre y de visibilidad, y quién entró o salió. Sus issues y comentarios ya estaban ocultos. Quienes son parte del team ven todo, como antes.',
      pt: 'Em Track › Ajustes › Audit log, um admin que não faz parte de um team privado não vê mais as entradas desse team: a criação, as mudanças de nome e de visibilidade, e quem entrou ou saiu. Os issues e comentários já ficavam ocultos. Quem faz parte do team vê tudo, como antes.',
    },
  ],
} satisfies ChangelogEntry;
