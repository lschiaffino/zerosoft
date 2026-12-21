import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-2310-crew-github-issues',
  date: '2026-12-20',
  title: {
    en: 'Crew: start a task from a GitHub issue',
    es: 'Crew: arrancá una tarea desde un issue de GitHub',
    pt: 'Crew: comece uma tarefa a partir de uma issue do GitHub',
  },
  items: [
    {
      product: 'crew',
      en: 'The new task dialog has Start from a GitHub issue. It lists the open issues of the repository you picked, newest first; search by words or type the issue number. Picking one fills the title (#12 and the issue title) and the request (the issue text and its link), and you can edit both before starting. The task page links to the issue, and the pull request says Fixes #12 so GitHub closes the issue when it merges. Crew reads the issues with your GitHub token only when you open the list or search, and saves nothing but the issue number. Your token needs read access to Issues.',
      es: 'El diálogo de tarea nueva tiene Empezar desde un issue de GitHub. Muestra los issues abiertos del repositorio que elegiste, los más nuevos primero; buscá por palabras o escribí el número. Al elegir uno se llenan el título (#12 y el título del issue) y el pedido (el texto del issue y su link), y podés cambiar los dos antes de arrancar. La tarea enlaza al issue y el pull request dice Fixes #12, así GitHub cierra el issue cuando se mergea. Crew lee los issues con tu token de GitHub solo cuando abrís la lista o buscás, y no guarda nada más que el número del issue. Tu token necesita lectura en Issues.',
      pt: 'O diálogo de tarefa nova tem Começar a partir de uma issue do GitHub. Ele lista as issues abertas do repositório que você escolheu, as mais novas primeiro; busque por palavras ou digite o número. Ao escolher uma, o título (#12 e o título da issue) e o pedido (o texto da issue e o link) são preenchidos, e você pode mudar os dois antes de começar. A tarefa tem o link da issue e o pull request diz Fixes #12, então o GitHub fecha a issue quando for mergeado. O Crew lê as issues com o seu token do GitHub só quando você abre a lista ou busca, e não salva nada além do número da issue. Seu token precisa de leitura em Issues.',
    },
  ],
} satisfies ChangelogEntry;
