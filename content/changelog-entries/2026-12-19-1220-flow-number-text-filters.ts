import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1220-flow-number-text-filters',
  date: '2026-12-19',
  title: {
    en: 'Flow: number and text filters',
    es: 'Flow: filtros de números y de texto',
    pt: 'Flow: filtros de números e de texto',
  },
  items: [
    {
      product: 'flow',
      en: 'Fields in Flow now take number filters (round, add, subtract, multiply, divide, abs, floor, ceil, currency) and text filters (capitalize, title, truncate, slugify), for example {{trigger.total | multiply:1.21 | round:2 | currency:USD}}. A value that is not a number stays as it was, so you can see it in the step.',
      es: 'Los campos de Flow ahora aceptan filtros de números (round, add, subtract, multiply, divide, abs, floor, ceil, currency) y de texto (capitalize, title, truncate, slugify), por ejemplo {{trigger.total | multiply:1.21 | round:2 | currency:USD}}. Si el valor no es un número queda como estaba, así lo ves en el paso.',
      pt: 'Os campos do Flow agora aceitam filtros de números (round, add, subtract, multiply, divide, abs, floor, ceil, currency) e de texto (capitalize, title, truncate, slugify), por exemplo {{trigger.total | multiply:1.21 | round:2 | currency:USD}}. Se o valor não for um número, ele fica como estava, e você vê isso no passo.',
    },
  ],
} satisfies ChangelogEntry;
