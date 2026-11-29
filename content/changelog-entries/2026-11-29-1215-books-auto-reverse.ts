import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1215-books-auto-reverse',
  date: '2026-11-29',
  title: {
    en: 'Books: journal entries that reverse themselves',
    es: 'Books: asientos que se revierten solos',
    pt: 'Books: lançamentos que se estornam sozinhos',
  },
  items: [
    {
      product: 'books',
      en: 'New manual journal entries have an optional "Reverse automatically on" date, for accruals and prepayments. On that day Books posts the opposite entry; if the period is already closed, it posts it today.',
      es: 'Los asientos manuales nuevos tienen una fecha opcional "Revertir automáticamente el", para devengamientos y pagos adelantados. Ese día Books registra el asiento contrario; si el período ya está cerrado, lo registra hoy.',
      pt: 'Os lançamentos manuais novos têm uma data opcional "Estornar automaticamente em", para provisões e pagamentos antecipados. Nesse dia o Books faz o lançamento contrário; se o período já estiver fechado, faz hoje.',
    },
  ],
} satisfies ChangelogEntry;
