import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1630-track-list-faster',
  date: '2026-12-25',
  title: {
    en: 'Track: long issue lists respond faster',
    es: 'Track: las listas largas de issues responden más rápido',
    pt: 'Track: as listas longas de issues respondem mais rápido',
  },
  items: [
    {
      product: 'track',
      en: 'Long issue lists now react faster to every change (editing a row, moving with the keyboard, loading more). In a list of 300 issues, the browser takes about 7 ms to redraw after a change instead of about 45 ms.',
      es: 'Las listas largas de issues ahora reaccionan más rápido a cada cambio (editar una fila, moverte con el teclado, cargar más). En una lista de 300 issues, el navegador tarda unos 7 ms en redibujar después de un cambio en lugar de unos 45 ms.',
      pt: 'As listas longas de issues agora reagem mais rápido a cada mudança (editar uma linha, mover com o teclado, carregar mais). Numa lista de 300 issues, o navegador leva cerca de 7 ms para redesenhar depois de uma mudança em vez de cerca de 45 ms.',
    },
  ],
} satisfies ChangelogEntry;
