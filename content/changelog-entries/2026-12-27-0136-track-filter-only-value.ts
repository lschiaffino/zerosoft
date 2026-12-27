import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-0136-track-filter-only-value',
  date: '2026-12-27',
  title: {
    en: 'Track: Option-click a filter value to keep only that one',
    es: 'Track: Option-clic en un valor del filtro deja solo ese',
    pt: 'Track: Option-clique num valor do filtro deixa só esse',
  },
  items: [
    {
      product: 'track',
      en: 'In the Filter menu and in the values of a filter, a click still adds or removes a value. Option-click (Alt-click on Windows and Linux), or Option+Enter, keeps only that value, so switching from one status or assignee to another takes one click instead of two.',
      es: 'En el menú Filter y en los valores de un filtro, un clic sigue sumando o sacando un valor. Option-clic (Alt-clic en Windows y Linux), u Option+Enter, deja solo ese valor: pasar de un estado o un asignado a otro es un clic en vez de dos.',
      pt: 'No menu Filter e nos valores de um filtro, um clique continua adicionando ou removendo um valor. Option-clique (Alt-clique no Windows e no Linux), ou Option+Enter, deixa só esse valor: trocar de um status ou responsável para outro leva um clique em vez de dois.',
    },
  ],
} satisfies ChangelogEntry;
