import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-0700-crew-preview',
  date: '2026-12-14',
  title: {
    en: 'Crew: coding agents in parallel, in internal preview',
    es: 'Crew: agentes de código en paralelo, en vista previa interna',
    pt: 'Crew: agentes de código em paralelo, em prévia interna',
  },
  items: [
    {
      product: 'crew',
      en: 'A new app to run coding agents in parallel, like Orca but in the browser. Write a task, pick one of the GitHub repositories you connected in Fleet and a base branch, and Claude Code or Codex works on it in its own VM with a fresh clone and its own crew/ branch. The list shows every task live (queued, running, done or failed), the terminal streams what the agent prints, the Changes tab shows the diff file by file, and Open pull request creates the commit and the PR with your GitHub account. Tasks are private; shared, they can be read by the people in the workspace who also have that repository. Your GitHub token is removed from the VM before the agent starts. It is in internal preview while the agents get their model key.',
      es: 'Una app nueva para correr agentes de código en paralelo, como Orca pero en el navegador. Escribí una tarea, elegí uno de los repositorios de GitHub que conectaste en Fleet y una rama base, y Claude Code o Codex trabaja en su propia VM con un clon nuevo y su propia rama crew/. La lista muestra cada tarea en vivo (en cola, corriendo, lista o con error), la terminal muestra lo que escribe el agente, la pestaña Cambios tiene el diff archivo por archivo, y Abrir pull request crea el commit y el PR con tu cuenta de GitHub. Las tareas son privadas; compartidas, las lee la gente del workspace que también tiene ese repositorio. Tu token de GitHub se borra de la VM antes de que arranque el agente. Está en vista previa interna mientras los agentes reciben su clave de modelo.',
      pt: 'Um app novo para rodar agentes de código em paralelo, como o Orca, mas no navegador. Escreva uma tarefa, escolha um dos repositórios do GitHub que você conectou no Fleet e um branch base, e o Claude Code ou o Codex trabalha na sua própria VM com um clone novo e seu próprio branch crew/. A lista mostra cada tarefa ao vivo (na fila, rodando, pronta ou com erro), o terminal mostra o que o agente escreve, a aba Alterações tem o diff arquivo por arquivo, e Abrir pull request cria o commit e o PR com sua conta do GitHub. As tarefas são privadas; compartilhadas, podem ser lidas pelas pessoas do workspace que também têm esse repositório. Seu token do GitHub sai da VM antes de o agente começar. Está em prévia interna enquanto os agentes recebem a chave de modelo.',
    },
  ],
} satisfies ChangelogEntry;
