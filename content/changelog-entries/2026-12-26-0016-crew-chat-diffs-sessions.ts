import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0016-crew-chat-diffs-sessions',
  date: '2026-12-26',
  title: {
    en: 'Crew: see each edit in the chat and resume past sessions',
    es: 'Crew: mirá cada edición en el chat y retomá sesiones anteriores',
    pt: 'Crew: veja cada edição no chat e retome sessões anteriores',
  },
  items: [
    {
      product: 'crew',
      en: 'In the Chat tab, every edit the agent makes shows its diff: open it to see the lines it removed and added. A session list at the top lets you read the agent\'s past sessions in the workspace and resume one in a new agent tab, with Claude Code or Codex picking up where it left off.',
      es: 'En la pestaña Chat, cada edición del agente muestra su diff: abrila para ver las líneas que sacó y las que agregó. Arriba, una lista de sesiones te deja leer las sesiones anteriores del agente en el workspace y retomar una en una pestaña de agente nueva, con Claude Code o Codex siguiendo donde quedaron.',
      pt: 'Na aba Chat, cada edição do agente mostra o diff: abra para ver as linhas que ele tirou e as que adicionou. No topo, uma lista de sessões deixa você ler as sessões anteriores do agente no workspace e retomar uma numa nova aba de agente, com o Claude Code ou o Codex continuando de onde pararam.',
    },
  ],
} satisfies ChangelogEntry;
