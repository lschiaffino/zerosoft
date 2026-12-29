import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0800-track-cmdk-recent-issues',
  date: '2026-12-28',
  title: {
    en: 'Track: your recent issues in ⌘K',
    es: 'Track: tus issues recientes en ⌘K',
    pt: 'Track: seus issues recentes no ⌘K',
  },
  items: [
    {
      product: 'track',
      en: 'In Track, opening ⌘K without typing shows the last 5 issues you opened on top, the latest first. Press Enter to go back to the one you just left. Start typing and you get the usual search. Only issues you can still see are listed.',
      es: 'En Track, si abrís ⌘K sin escribir, arriba aparecen los últimos 5 issues que abriste, el último primero. Con Enter volvés al que acabás de dejar. Si empezás a escribir, buscás como siempre. Solo se listan los issues que todavía podés ver.',
      pt: 'No Track, ao abrir o ⌘K sem digitar, os últimos 5 issues que você abriu aparecem no topo, o último primeiro. Com Enter você volta ao que acabou de deixar. Se começar a digitar, a busca é a de sempre. Só aparecem os issues que você ainda pode ver.',
    },
  ],
} satisfies ChangelogEntry;
