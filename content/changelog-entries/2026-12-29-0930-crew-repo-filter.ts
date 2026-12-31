import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0930-crew-repo-filter',
  date: '2026-12-29',
  title: {
    en: 'Crew: filter tasks by repository, and the list search finds what you asked for',
    es: 'Crew: filtrá las tareas por repositorio, y la búsqueda de la lista encuentra lo que pediste',
    pt: 'Crew: filtre as tarefas por repositório, e a busca da lista encontra o que você pediu',
  },
  items: [
    {
      product: 'crew',
      en: 'When your tasks span two or more repositories, the task list has a repository menu next to the search. The All, Working, Finished and Archived counts follow it. The search box works like ⌘K now: every word anywhere in the title, the request or the latest follow-up, in any order, with or without accents, and #123 for the task whose pull request or GitHub issue is 123.',
      es: 'Cuando tus tareas están en dos o más repositorios, la lista tiene un menú de repositorio al lado de la búsqueda. Los números de Todas, Trabajando, Terminadas y Archivadas lo siguen. La búsqueda ahora funciona como ⌘K: cada palabra en cualquier parte del título, el pedido o el último seguimiento, en cualquier orden, con o sin acentos, y #123 para la tarea cuyo pull request o issue de GitHub es el 123.',
      pt: 'Quando suas tarefas estão em dois ou mais repositórios, a lista tem um menu de repositório ao lado da busca. Os números de Todas, Trabalhando, Terminadas e Arquivadas acompanham a escolha. A busca agora funciona como o ⌘K: cada palavra em qualquer parte do título, do pedido ou do último acompanhamento, em qualquer ordem, com ou sem acento, e #123 para a tarefa cujo pull request ou issue do GitHub é o 123.',
    },
  ],
} satisfies ChangelogEntry;
