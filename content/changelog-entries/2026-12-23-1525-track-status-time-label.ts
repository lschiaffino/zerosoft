import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1525-track-status-time-label',
  date: '2026-12-23',
  title: {
    en: 'Track: time in status reads right',
    es: 'Track: el tiempo en el status se lee bien',
    pt: 'Track: o tempo no status se lê certo',
  },
  items: [
    {
      product: 'track',
      en: 'The time an issue has spent in its status said "In In Progress for 6m" on the issue page and in the list. It now says "In Progress for 6m".',
      es: 'El tiempo que un issue lleva en su status decía "En En curso desde hace 6m" en la página del issue y en la lista. Ahora dice "En curso desde hace 6m".',
      pt: 'O tempo que um issue está no seu status dizia "Em Em andamento há 6m" na página do issue e na lista. Agora diz "Em andamento há 6m".',
    },
  ],
} satisfies ChangelogEntry;
