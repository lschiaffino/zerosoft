import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1800-track-pr-review-all-comments',
  date: '2026-12-28',
  title: {
    en: 'Track: reviewing a busy pull request shows every comment',
    es: 'Track: al revisar un pull request con mucho movimiento se ven todos los comentarios',
    pt: 'Track: ao revisar um pull request movimentado, todos os comentários aparecem',
  },
  items: [
    {
      product: 'track',
      en: 'When you review a linked pull request from an issue, Track read only the first 100 line comments, reviews and threads from GitHub. On a long review the newest ones were missing, and resolving one of them or applying its suggested change said it did not exist. Now Track reads every page, up to 1,000 of each.',
      es: 'Cuando revisás un pull request vinculado desde un issue, Track leía de GitHub solo los primeros 100 comentarios en líneas, reviews e hilos. En una revisión larga faltaban los más nuevos, y al resolver uno de esos hilos o aplicar su cambio sugerido decía que no existía. Ahora Track lee todas las páginas, hasta 1.000 de cada uno.',
      pt: 'Quando você revisa um pull request vinculado a partir de um issue, o Track lia do GitHub só os primeiros 100 comentários em linhas, reviews e threads. Em uma revisão longa faltavam os mais novos, e resolver uma dessas threads ou aplicar a mudança sugerida dizia que ela não existia. Agora o Track lê todas as páginas, até 1.000 de cada.',
    },
  ],
} satisfies ChangelogEntry;
