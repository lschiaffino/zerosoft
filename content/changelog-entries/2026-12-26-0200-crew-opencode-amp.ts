import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-0200-crew-opencode-amp',
  date: '2026-12-26',
  title: {
    en: 'Crew: OpenCode and Amp in workspaces',
    es: 'Crew: OpenCode y Amp en los workspaces',
    pt: 'Crew: OpenCode e Amp nos workspaces',
  },
  items: [
    {
      product: 'crew',
      en: 'When you create a workspace you can now pick OpenCode or Amp as its agent, besides Claude Code and Codex. OpenCode uses the workspace\'s own Anthropic key if you saved one; with Amp, you sign in with your Amp account in the terminal.',
      es: 'Al crear un workspace ahora podés elegir OpenCode o Amp como agente, además de Claude Code y Codex. OpenCode usa la clave propia de Anthropic del workspace si guardaste una; con Amp, entrás con tu cuenta de Amp en la terminal.',
      pt: 'Ao criar um workspace agora você pode escolher OpenCode ou Amp como agente, além de Claude Code e Codex. O OpenCode usa a chave própria da Anthropic do workspace se você salvou uma; com o Amp, você entra com sua conta do Amp no terminal.',
    },
  ],
} satisfies ChangelogEntry;
