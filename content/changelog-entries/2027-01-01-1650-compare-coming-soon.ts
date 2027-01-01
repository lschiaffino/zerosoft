import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1650-compare-coming-soon',
  date: '2027-01-01',
  title: {
    en: 'Comparisons: apps that are coming soon show no parity percentage',
    es: 'Comparaciones: las apps que todavía no salieron no muestran porcentaje de paridad',
    pt: 'Comparações: os apps que ainda não saíram não mostram porcentagem de paridade',
  },
  items: [
    {
      product: 'platform',
      en: 'The comparisons page showed a parity percentage for apps you can\'t use yet, like Agents at 98% against Intercom Fin, while the table on the home page already said "Coming soon" for them. The comparisons page now says "Coming soon" too. The counts of included, partial and missing capabilities are still there.',
      es: 'La página de comparaciones mostraba un porcentaje de paridad para apps que todavía no se pueden usar, como Agents con 98% contra Intercom Fin, mientras la tabla del inicio ya decía "Próximamente". Ahora las comparaciones también dicen "Próximamente". Las cuentas de capacidades incluidas, parciales y faltantes siguen ahí.',
      pt: 'A página de comparações mostrava uma porcentagem de paridade para apps que ainda não dá para usar, como o Agents com 98% contra o Intercom Fin, enquanto a tabela do início já dizia "Em breve". Agora as comparações também dizem "Em breve". As contagens de recursos incluídos, parciais e faltantes continuam lá.',
    },
  ],
} satisfies ChangelogEntry;
