import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1900-track-group-estimate-totals',
  date: '2026-12-28',
  title: {
    en: 'Track: groups and board columns can add up estimates',
    es: 'Track: los grupos y las columnas del tablero pueden sumar estimaciones',
    pt: 'Track: grupos e colunas do board podem somar estimativas',
  },
  items: [
    {
      product: 'track',
      en: 'In Display › Group totals, pick Estimate and every group in the list, every board column and every board row shows the sum of its estimates instead of how many issues it has, as in Linear. It counts every issue that matches the filters, even the ones not loaded yet. Issues without an estimate add 0, and T-shirt sizes add their points. Pick Issues to go back. Each view remembers your choice.',
      es: 'En Display › Totales de grupo, elegí Estimación y cada grupo de la lista, cada columna y cada fila del tablero muestran la suma de sus estimaciones en vez de cuántos issues tienen, como en Linear. Cuenta todos los issues que cumplen los filtros, aunque todavía no se hayan cargado. Los issues sin estimación suman 0 y los talles de remera suman sus puntos. Elegí Issues para volver. Cada vista recuerda lo que elegiste.',
      pt: 'Em Display › Totais do grupo, escolha Estimativa e cada grupo da lista, cada coluna e cada linha do board mostram a soma das estimativas em vez de quantos issues têm, como no Linear. Conta todos os issues que batem com os filtros, mesmo os que ainda não carregaram. Issues sem estimativa somam 0 e os tamanhos de camiseta somam seus pontos. Escolha Issues para voltar. Cada visualização lembra a sua escolha.',
    },
  ],
} satisfies ChangelogEntry;
