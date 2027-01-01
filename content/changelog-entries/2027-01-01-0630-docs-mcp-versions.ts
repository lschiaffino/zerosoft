import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-0630-docs-mcp-versions',
  date: '2027-01-01',
  title: {
    en: 'Docs MCP: an agent can undo its edit from the page history',
    es: 'MCP de Docs: un agente puede deshacer su cambio desde el historial',
    pt: 'MCP do Docs: um agente pode desfazer a mudança pelo histórico',
  },
  items: [
    {
      product: 'docs',
      en: 'The Docs MCP server has two new tools. list_versions shows a page’s saved versions with when and who, and restore_version brings one back, like History › Restore. Before restoring, the current state is saved as a version too, so the restore can be undone. Restoring needs edit access and a docs:write key, doesn’t work on a locked page, and shows up in the Docs audit log.',
      es: 'El servidor MCP de Docs tiene dos herramientas nuevas. list_versions muestra las versiones guardadas de una página, con cuándo y quién, y restore_version vuelve a una, como Historial › Restaurar. Antes de restaurar, el estado actual también queda guardado como versión, así se puede deshacer. Restaurar pide permiso de edición y una key docs:write, no anda en una página bloqueada y queda en el registro de auditoría de Docs.',
      pt: 'O servidor MCP do Docs tem duas ferramentas novas. list_versions mostra as versões salvas de uma página, com quando e quem, e restore_version volta para uma delas, como Histórico › Restaurar. Antes de restaurar, o estado atual também fica salvo como versão, então dá para desfazer. Restaurar pede permissão de edição e uma key docs:write, não funciona numa página bloqueada e fica no registro de auditoria do Docs.',
    },
  ],
} satisfies ChangelogEntry;
