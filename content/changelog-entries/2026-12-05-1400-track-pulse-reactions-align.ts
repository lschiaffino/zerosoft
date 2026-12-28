import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1400-track-pulse-reactions-align',
  date: '2026-12-05',
  title: {
    en: 'Track: reactions in Updates line up with the update',
    es: 'Track: las reacciones en Updates se alinean con el update',
    pt: 'Track: as reações em Updates se alinham com o update',
  },
  items: [
    {
      product: 'track',
      en: 'In Track › Updates, the row of reactions under each update started further right than the text above it. It now starts at the same edge.',
      es: 'En Track › Updates, la fila de reacciones de cada update arrancaba más a la derecha que el texto de arriba. Ahora arranca en el mismo borde.',
      pt: 'Em Track › Updates, a fileira de reações de cada update começava mais à direita que o texto acima. Agora começa na mesma borda.',
    },
  ],
} satisfies ChangelogEntry;
