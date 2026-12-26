import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1653-agents-public-failure',
  date: '2026-12-25',
  title: {
    en: 'Agents: you get a notice when the public page can’t answer',
    es: 'Agents: te avisamos cuando la página pública no puede contestar',
    pt: 'Agents: você recebe um aviso quando a página pública não consegue responder',
  },
  items: [
    {
      product: 'agents',
      en: 'If the AI model fails on an agent’s public page and the agent has no handoff to a human, you now get a notification with the cause (no credits, invalid key or monthly quota) and how to fix it. Visitors still see only a message asking them to try again later. You get one notice per agent until you read it. On small screens, the chat box keeps its full width and the buttons move to their own line. On the first message of a conversation, an error message no longer disappears a moment after it shows up.',
      es: 'Si el modelo de IA falla en la página pública de un agente y el agente no deriva a una persona, ahora recibís un aviso con la causa (sin créditos, key inválida o cuota del mes) y cómo resolverla. El visitante sigue viendo solo un mensaje que le pide probar más tarde. Llega un aviso por agente hasta que lo leés. En pantallas chicas, la caja del chat ocupa todo el ancho y los botones pasan a su propia línea. En el primer mensaje de una conversación, el aviso de error ya no desaparece al instante.',
      pt: 'Se o modelo de IA falhar na página pública de um agente e o agente não transferir para uma pessoa, agora você recebe um aviso com a causa (sem créditos, key inválida ou cota do mês) e como resolver. O visitante continua vendo só uma mensagem pedindo para tentar mais tarde. Chega um aviso por agente até você ler. Em telas pequenas, a caixa do chat ocupa toda a largura e os botões vão para a própria linha. Na primeira mensagem de uma conversa, o aviso de erro não some mais logo depois de aparecer.',
    },
  ],
} satisfies ChangelogEntry;
