import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-0700-crew-workspace-issue',
  date: '2026-12-25',
  title: {
    en: 'Crew: open a workspace from a GitHub or Track issue',
    es: 'Crew: abrí un workspace desde un issue de GitHub o de Track',
    pt: 'Crew: abra um workspace a partir de uma issue do GitHub ou do Track',
  },
  items: [
    {
      product: 'crew',
      en: 'In the new workspace dialog, pick an open issue from the repo (search or type its number), or choose "Open a Crew workspace" in a Track issue\'s menu. The workspace takes the issue\'s name, and once the agent is up in its terminal, one click sends it the issue. The pull request closes the issue when it merges.',
      es: 'En el diálogo de workspace nuevo, elegí un issue abierto del repo (buscalo o escribí su número), o tocá "Abrir un workspace de Crew" en el menú de un issue de Track. El workspace toma el nombre del issue y, cuando el agente ya arrancó en su terminal, con un clic le mandás el issue. El pull request cierra el issue al mergearse.',
      pt: 'No diálogo de workspace novo, escolha uma issue aberta do repo (busque ou digite o número), ou toque em "Abrir um workspace do Crew" no menu de uma issue do Track. O workspace leva o nome da issue e, quando o agente já subiu no terminal, um clique manda a issue para ele. O pull request fecha a issue quando é mergeado.',
    },
  ],
} satisfies ChangelogEntry;
