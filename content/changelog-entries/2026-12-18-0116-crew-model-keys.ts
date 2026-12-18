import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-0116-crew-model-keys',
  date: '2026-12-18',
  title: {
    en: 'Crew: your workspace\'s own model key',
    es: 'Crew: la clave del modelo propia del workspace',
    pt: 'Crew: a chave do modelo própria do workspace',
  },
  items: [
    {
      product: 'crew',
      en: 'Owners and admins can save the workspace\'s own Anthropic key (Claude Code) or OpenAI key (Codex) in Crew settings. Tasks that start afterwards, including the ones delegated from a Track issue, run with that key and are billed to that account; the task shows when it ran with the workspace key. The key is stored encrypted, never shown again (only its last 4 characters), and removed from the agent output. Members see whether there is one. Without a key, tasks keep using the server\'s.',
      es: 'Dueñas y admins pueden guardar la clave propia de Anthropic (Claude Code) u OpenAI (Codex) del workspace en los ajustes de Crew. Las tareas que arrancan después, también las delegadas desde un issue de Track, corren con esa clave y se cobran a esa cuenta; la tarea muestra cuándo corrió con la clave del workspace. La clave se guarda cifrada, no se vuelve a mostrar (solo sus últimos 4 caracteres) y se saca de la salida del agente. Los miembros ven si hay una. Sin clave, las tareas siguen usando la del servidor.',
      pt: 'Donas e admins podem salvar a chave própria da Anthropic (Claude Code) ou da OpenAI (Codex) do workspace nas configurações do Crew. As tarefas que começam depois, também as delegadas de um issue do Track, rodam com essa chave e são cobradas nessa conta; a tarefa mostra quando rodou com a chave do workspace. A chave fica cifrada, não é mostrada de novo (só os últimos 4 caracteres) e é removida da saída do agente. Os membros veem se há uma. Sem chave, as tarefas continuam usando a do servidor.',
    },
  ],
} satisfies ChangelogEntry;
