import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1415-crew-pr-newest-comments',
  date: '2026-12-28',
  title: {
    en: 'Crew: on long pull requests, the latest comments reach the agent',
    es: 'Crew: en los pull requests largos, los últimos comentarios llegan al agente',
    pt: 'Crew: em pull requests longos, os últimos comentários chegam ao agente',
  },
  items: [
    {
      product: 'crew',
      en: 'When a pull request had more than 100 reviews or conversation comments, bringing in its comments read the oldest 100, so the newest feedback never reached the agent. Now Crew reads the newest ones. It works the same in tasks and workspaces.',
      es: 'Cuando un pull request tenía más de 100 reviews o comentarios en la conversación, al traer sus comentarios se leían los 100 más viejos y lo último que te dijeron nunca llegaba al agente. Ahora Crew lee los más nuevos. Funciona igual en tareas y espacios de trabajo.',
      pt: 'Quando um pull request tinha mais de 100 reviews ou comentários na conversa, ao trazer os comentários eram lidos os 100 mais antigos, e o feedback mais recente nunca chegava ao agente. Agora o Crew lê os mais novos. Funciona igual em tarefas e espaços de trabalho.',
    },
  ],
} satisfies ChangelogEntry;
