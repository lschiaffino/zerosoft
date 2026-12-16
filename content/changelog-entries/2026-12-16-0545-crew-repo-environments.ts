import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-0545-crew-repo-environments',
  date: '2026-12-16',
  title: {
    en: 'Crew: an environment for each repository',
    es: 'Crew: un entorno para cada repo',
    pt: 'Crew: um ambiente para cada repositório',
  },
  items: [
    {
      product: 'crew',
      en: 'Crew settings now have Repository environments: a setup command for each repository, such as installing dependencies, that runs in the VM before the agent starts, on every task of the workspace, including the ones delegated from a Track issue. It runs without the model key and for up to 10 minutes, and if it fails the task stops with a clear error instead of running the agent. Owners and admins change it; everyone else sees it.',
      es: 'Los ajustes de Crew ahora tienen Entornos de los repos: un comando de preparación para cada repo, como instalar dependencias, que corre en la VM antes de que arranque el agente, en todas las tareas del workspace, también las que se delegan desde un issue de Track. Corre sin la clave del modelo y por hasta 10 minutos, y si falla la tarea se detiene con un error claro en vez de correr el agente. Lo cambian los dueños y admins; el resto lo ve.',
      pt: 'As configurações do Crew agora têm Ambientes dos repositórios: um comando de preparação para cada repositório, como instalar dependências, que roda na VM antes de o agente começar, em todas as tarefas do workspace, inclusive as delegadas a partir de um issue do Track. Roda sem a chave do modelo e por até 10 minutos, e se falhar a tarefa para com um erro claro em vez de rodar o agente. Donos e admins o alteram; os demais o veem.',
    },
  ],
} satisfies ChangelogEntry;
