import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-2111-track-run-flow',
  date: '2026-12-10',
  title: {
    en: 'Track: run a flow on the issues you pick',
    es: 'Track: correr un flow sobre los issues que elegís',
    pt: 'Track: rodar um flow nos issues que você escolhe',
  },
  items: [
    {
      product: 'track',
      en: 'Select issues with X (or open one) and use ⌘K › Run flow… to start a Flow automation on each of them, like Linear Loops on a selection. The list shows enabled flows with a manual trigger or an issue created or updated trigger, and each issue gets its own run with the same data the issue event sends. Up to 50 issues at a time. Workspace admins and owners can run them, and a flow made by someone else runs with the access of the person who started it.',
      es: 'Elegí issues con X (o abrí uno) y usá ⌘K › Correr flow… para arrancar una automatización de Flow en cada uno, como los Loops de Linear sobre una selección. La lista muestra los flows habilitados con trigger manual o de issue creado o cambiado, y cada issue tiene su propia corrida con los mismos datos que manda el evento del issue. Hasta 50 issues por vez. Lo pueden hacer los admins y owners del workspace, y un flow creado por otra persona corre con el acceso de quien lo lanzó.',
      pt: 'Escolha issues com X (ou abra um) e use ⌘K › Rodar flow… para iniciar uma automação do Flow em cada um, como os Loops do Linear sobre uma seleção. A lista mostra os flows ativos com trigger manual ou de issue criado ou alterado, e cada issue tem a sua própria execução com os mesmos dados que o evento do issue envia. Até 50 issues por vez. Admins e owners do workspace podem fazer isso, e um flow criado por outra pessoa roda com o acesso de quem o iniciou.',
    },
  ],
} satisfies ChangelogEntry;
