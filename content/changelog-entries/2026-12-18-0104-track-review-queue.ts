import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0104-track-review-queue',
  date: '2026-12-18',
  title: {
    en: 'Track: pull requests without an issue in your Reviews',
    es: 'Track: pull requests sin issue en tus Reviews',
    pt: 'Track: pull requests sem issue nas suas Reviews',
  },
  items: [
    {
      product: 'track',
      en: 'The Reviews tab in My issues also lists the open pull requests that ask you for a review on GitHub and are not linked to any issue, below the issues, including requests made to a GitHub team you belong to. Each one opens the same review as an issue: the diff, line comments and threads, approve or request changes, suggestions and merge, with the GitHub account you connected in Fleet. A pull request leaves the list once you review it. If it is linked to an issue whose request Track did not get, the issue shows next to it.',
      es: 'La pestaña Reviews de Mis issues también lista, debajo de los issues, los pull requests abiertos que te piden una review en GitHub y no están vinculados a ningún issue, incluidos los pedidos a un equipo de GitHub del que sos parte. Cada uno abre la misma revisión que un issue: el diff, comentarios en líneas e hilos, aprobar o pedir cambios, sugerencias y merge, con la cuenta de GitHub que conectaste en Fleet. Un pull request sale de la lista cuando lo revisás. Si está vinculado a un issue cuyo pedido no llegó a Track, el issue aparece al lado.',
      pt: 'A aba Reviews de Meus issues também lista, abaixo dos issues, os pull requests abertos que pedem a sua review no GitHub e não estão vinculados a nenhum issue, incluindo pedidos a uma equipe do GitHub da qual você faz parte. Cada um abre a mesma revisão de um issue: o diff, comentários em linhas e threads, aprovar ou pedir mudanças, sugestões e merge, com a conta do GitHub que você conectou no Fleet. Um pull request sai da lista quando você o revisa. Se estiver vinculado a um issue cujo pedido não chegou ao Track, o issue aparece ao lado.',
    },
  ],
} satisfies ChangelogEntry;
