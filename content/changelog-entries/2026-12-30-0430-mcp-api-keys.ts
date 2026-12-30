import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0430-mcp-api-keys',
  date: '2026-12-30',
  title: {
    en: 'Manage your API keys through the MCP',
    es: 'Manejá tus API keys por el MCP',
    pt: 'Gerencie suas API keys pelo MCP',
  },
  items: [
    {
      product: 'workspace',
      en: 'An agent connected to the zerosoft MCP can now list, create and revoke your API keys. Only yours, even if you are an admin. A key made this way always expires (30 days by default, 90 at most), never has more access than the connection that made it, and never includes Inbox: keys that can read your messages are created only by you, in Settings › API.',
      es: 'Un agente conectado al MCP de zerosoft ahora puede listar, crear y revocar tus API keys. Solo las tuyas, aunque seas admin. Una key creada así siempre vence (a los 30 días por defecto, 90 como mucho), nunca tiene más acceso que la conexión que la creó y nunca incluye Inbox: las keys que leen tus mensajes las creás solo vos, en Ajustes › API.',
      pt: 'Um agente conectado ao MCP do zerosoft agora pode listar, criar e revogar suas API keys. Só as suas, mesmo que você seja admin. Uma key criada assim sempre expira (em 30 dias por padrão, 90 no máximo), nunca tem mais acesso que a conexão que a criou e nunca inclui o Inbox: as keys que leem suas mensagens são criadas só por você, em Ajustes › API.',
    },
  ],
} satisfies ChangelogEntry;
