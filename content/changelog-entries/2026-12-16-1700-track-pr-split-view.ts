import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-1700-track-pr-split-view',
  date: '2026-12-16',
  title: {
    en: 'Track: split view for pull request reviews',
    es: 'Track: vista dividida en la revisión de pull requests',
    pt: 'Track: visão dividida na revisão de pull requests',
  },
  items: [
    {
      product: 'track',
      en: 'The pull request review inside an issue now has Unified and Split views. Split shows the old code on the left and the new code on the right, with each removed line next to the line that replaced it. You can comment on either side, and threads stay on their line. Track remembers your choice in this browser. On phones the review stays unified, since two columns do not fit.',
      es: 'La revisión de un pull request dentro del issue ahora tiene vista Unificada y Dividida. La dividida muestra el código de antes a la izquierda y el nuevo a la derecha, con cada línea quitada al lado de la que la reemplazó. Podés comentar cualquiera de los dos lados y los hilos quedan en su línea. Track recuerda tu elección en este navegador. En el teléfono la revisión sigue unificada, porque dos columnas no entran.',
      pt: 'A revisão de um pull request dentro do issue agora tem visão Unificada e Dividida. A dividida mostra o código de antes à esquerda e o novo à direita, com cada linha removida ao lado da que a substituiu. Você pode comentar qualquer um dos lados e as threads ficam na sua linha. O Track lembra a sua escolha neste navegador. No celular a revisão continua unificada, porque duas colunas não cabem.',
    },
  ],
} satisfies ChangelogEntry;
