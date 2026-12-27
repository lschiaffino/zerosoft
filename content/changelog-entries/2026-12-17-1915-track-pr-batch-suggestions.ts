import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1915-track-pr-batch-suggestions',
  date: '2026-12-17',
  title: {
    en: 'Track: commit several suggestions in one commit from the pull request review',
    es: 'Track: aplicar varias sugerencias en un solo commit desde la revisión del pull request',
    pt: 'Track: aplicar várias sugestões num só commit pela revisão do pull request',
  },
  items: [
    {
      product: 'track',
      en: 'In the pull request review, each suggested change now has Add to batch next to Commit suggestion, as on GitHub. Pick suggestions from one or several files, and the batch bar at the top of the review says how many and lets you commit them all at once: one commit on the pull request branch with your GitHub account in Fleet, with each file keeping its mode, and every conversation resolved. Two suggestions that change the same lines cannot go in the same batch, and up to 25 go in one commit. As with a single suggestion, it only commits on the version you reviewed.',
      es: 'En la revisión del pull request, cada cambio sugerido ahora tiene Sumar a la tanda al lado de Aplicar sugerencia, como en GitHub. Elegí sugerencias de uno o varios archivos, y la barra de la tanda arriba de la revisión dice cuántas son y las aplica todas juntas: un solo commit en la rama del pull request con tu cuenta de GitHub en Fleet, con cada archivo con el modo que tenía, y todos los hilos resueltos. Dos sugerencias que cambian las mismas líneas no entran en la misma tanda, y van hasta 25 por commit. Igual que con una sola, aplica solo sobre la versión que revisaste.',
      pt: 'Na revisão do pull request, cada mudança sugerida agora tem Adicionar ao lote ao lado de Aplicar sugestão, como no GitHub. Escolha sugestões de um ou vários arquivos, e a barra do lote no topo da revisão diz quantas são e aplica todas juntas: um só commit no branch do pull request com a sua conta do GitHub no Fleet, com cada arquivo com o modo que tinha, e todas as threads resolvidas. Duas sugestões que mudam as mesmas linhas não entram no mesmo lote, e vão até 25 por commit. Como com uma só, aplica só sobre a versão que você revisou.',
    },
  ],
} satisfies ChangelogEntry;
