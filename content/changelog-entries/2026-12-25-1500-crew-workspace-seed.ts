import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1500-crew-workspace-seed',
  date: '2026-12-25',
  title: {
    en: 'Crew: the agent starts on the issue by itself',
    es: 'Crew: el agente arranca solo con el issue',
    pt: 'Crew: o agente começa sozinho com a issue',
  },
  items: [
    {
      product: 'crew',
      en: 'A workspace opened from a GitHub or Track issue no longer asks you to send the issue. Claude Code or Codex starts with it as the first message, right after its own welcome or sign-in screen.',
      es: 'Un workspace que abriste desde un issue de GitHub o de Track ya no te pide que mandes el issue. Claude Code o Codex arranca con él como primer mensaje, justo después de su pantalla de bienvenida o de inicio de sesión.',
      pt: 'Um workspace aberto a partir de uma issue do GitHub ou do Track não pede mais para você enviar a issue. O Claude Code ou o Codex começa com ela como primeira mensagem, logo depois da própria tela de boas-vindas ou de login.',
    },
  ],
} satisfies ChangelogEntry;
