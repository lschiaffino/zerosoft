import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-2220-assistant-docs-crew-tools',
  date: '2026-12-31',
  title: {
    en: 'The assistant reads and adds to your Docs, and follows your Crew tasks',
    es: 'El asistente lee y suma a tus Docs, y sigue tus tareas de Crew',
    pt: 'O assistente lê e complementa seus Docs, e acompanha suas tarefas do Crew',
  },
  items: [
    {
      product: 'docs',
      en: 'The assistant can now browse the page tree and your teamspaces, read a whole page with its comments, and prepare adding content at the end of a page or a comment for you to confirm. It only sees the pages you can see.',
      es: 'El asistente ahora puede recorrer el árbol de páginas y tus teamspaces, leer una página entera con sus comentarios, y preparar contenido al final de una página o un comentario para que confirmes. Solo ve las páginas que vos podés ver.',
      pt: 'O assistente agora pode percorrer a árvore de páginas e seus teamspaces, ler uma página inteira com seus comentários, e preparar conteúdo no fim de uma página ou um comentário para você confirmar. Ele só vê as páginas que você pode ver.',
    },
    {
      product: 'crew',
      en: 'Ask the assistant how your Crew agents are doing: it counts the tasks per status, lists the running, finished or failed ones with their pull request, and shows the repos and what was spent this month.',
      es: 'Preguntale al asistente cómo vienen tus agentes de Crew: cuenta las tareas por estado, lista las que están corriendo, terminadas o con error con su pull request, y muestra los repos y lo gastado en el mes.',
      pt: 'Pergunte ao assistente como estão seus agentes do Crew: ele conta as tarefas por status, lista as que estão rodando, terminadas ou com erro com seu pull request, e mostra os repositórios e o gasto do mês.',
    },
  ],
} satisfies ChangelogEntry;
