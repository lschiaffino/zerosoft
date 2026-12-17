import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1426-track-my-reviews',
  date: '2026-12-17',
  title: {
    en: 'Track: a Reviews tab in My issues',
    es: 'Track: pestaña Reviews en Mis issues',
    pt: 'Track: aba Reviews em Meus issues',
  },
  items: [
    {
      product: 'track',
      en: 'My issues has a Reviews tab: the issues whose linked pull request asks you for a review on GitHub, across teams. Track finds you by the GitHub account you connected in Fleet, so nobody has to type their GitHub username. An issue leaves the tab when you review the pull request (from Track or on GitHub) or it closes. Without GitHub in Fleet, the tab says so and links to Fleet. Review requests arrive through the GitHub integration of the workspace.',
      es: 'Mis issues tiene una pestaña Reviews: los issues cuyo pull request vinculado te pide una review en GitHub, de todos los teams. Track te encuentra por la cuenta de GitHub que conectaste en Fleet, así que nadie tiene que escribir su usuario de GitHub. Un issue sale de la pestaña cuando revisás el pull request (desde Track o en GitHub) o cuando se cierra. Sin GitHub en Fleet, la pestaña lo dice y lleva a Fleet. Los pedidos de review llegan por la integración de GitHub del workspace.',
      pt: 'Meus issues tem uma aba Reviews: os issues cujo pull request vinculado pede uma review a você no GitHub, de todos os teams. O Track encontra você pela conta do GitHub que você conectou no Fleet, então ninguém precisa digitar o usuário do GitHub. Um issue sai da aba quando você revisa o pull request (pelo Track ou no GitHub) ou quando ele é fechado. Sem GitHub no Fleet, a aba avisa e leva ao Fleet. Os pedidos de review chegam pela integração do GitHub do workspace.',
    },
  ],
} satisfies ChangelogEntry;
