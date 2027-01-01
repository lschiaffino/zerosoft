import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1215-analytics-progress-viz',
  date: '2027-01-01',
  title: {
    en: 'Analytics: show a number against a goal',
    es: 'Analytics: mostrá un número contra una meta',
    pt: 'Analytics: mostre um número contra uma meta',
  },
  items: [
    {
      product: 'analytics',
      en: 'Questions with a numeric result have a new Progress visualization. Set a goal and the number shows as a bar with its percentage, and it keeps going past 100% if you beat the goal. Without a goal it asks you to set one.',
      es: 'Las preguntas con un resultado numérico tienen una visualización nueva, Progreso. Definí una meta y el número se muestra como una barra con su porcentaje, que sigue pasando de 100% si superás la meta. Sin meta, te pide que definas una.',
      pt: 'As perguntas com resultado numérico têm uma nova visualização, Progresso. Defina uma meta e o número aparece como uma barra com a porcentagem, que passa de 100% se você superar a meta. Sem meta, ela pede que você defina uma.',
    },
  ],
} satisfies ChangelogEntry;
