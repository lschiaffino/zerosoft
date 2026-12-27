import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1715-crew-diff-accented-names',
  date: '2026-12-27',
  title: {
    en: 'Crew: files with accents in their name show up by name in the diff',
    es: 'Crew: los archivos con acentos en el nombre aparecen con su nombre en el diff',
    pt: 'Crew: arquivos com acento no nome aparecem com o nome certo no diff',
  },
  items: [
    {
      product: 'crew',
      en: 'A file like docs/año.md or configuração.ts used to appear in the diff of a task under an escaped name between quotes, and notes on its lines went back to the agent with that name. Now the diff shows the real name, the same one as in the list of changed files. It applies to tasks and workspaces that run from now on.',
      es: 'Un archivo como docs/año.md o configuração.ts aparecía en el diff de una tarea con un nombre escapado y entre comillas, y las notas sobre sus líneas le llegaban al agente con ese nombre. Ahora el diff muestra el nombre real, el mismo que en la lista de archivos cambiados. Vale para las tareas y los espacios de trabajo que corran desde ahora.',
      pt: 'Um arquivo como docs/año.md ou configuração.ts aparecia no diff de uma tarefa com um nome escapado e entre aspas, e as notas nas suas linhas chegavam ao agente com esse nome. Agora o diff mostra o nome real, o mesmo da lista de arquivos alterados. Vale para as tarefas e os espaços de trabalho que rodarem a partir de agora.',
    },
  ],
} satisfies ChangelogEntry;
