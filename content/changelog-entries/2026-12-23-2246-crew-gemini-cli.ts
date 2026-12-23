import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-2246-crew-gemini-cli',
  date: '2026-12-23',
  title: {
    en: 'Crew: Gemini CLI as a third agent',
    es: 'Crew: Gemini CLI como tercer agente',
    pt: 'Crew: Gemini CLI como terceiro agente',
  },
  items: [
    {
      product: 'crew',
      en: 'Besides Claude Code and Codex, a task can now run Gemini CLI, Google\'s coding agent, in its own VM and branch, with Pro, Flash or Flash-Lite as the model. Owners and admins save the workspace\'s Gemini API key (AIza…) in Crew settings, next to the Anthropic and OpenAI keys; it is stored encrypted and kept out of the environment setup. The terminal shows what Gemini writes and the tools it calls. Gemini reports only tokens, so its cost in the monthly spend is an estimate at Gemini 3 Pro list prices.',
      es: 'Además de Claude Code y Codex, una tarea ahora puede correr Gemini CLI, el agente de código de Google, en su propia VM y su rama, con Pro, Flash o Flash-Lite como modelo. Dueñas y admins guardan la clave de la Gemini API del workspace (AIza…) en los ajustes de Crew, al lado de las de Anthropic y OpenAI; se guarda cifrada y no entra a la preparación del entorno. La terminal muestra lo que escribe Gemini y las herramientas que usa. Gemini solo informa tokens, así que su costo en el gasto del mes es una estimación con los precios de lista de Gemini 3 Pro.',
      pt: 'Além de Claude Code e Codex, uma tarefa agora pode rodar o Gemini CLI, o agente de código do Google, na própria VM e no próprio branch, com Pro, Flash ou Flash-Lite como modelo. Donas e admins salvam a chave da Gemini API do workspace (AIza…) nos ajustes do Crew, ao lado das chaves da Anthropic e da OpenAI; ela fica criptografada e não entra na preparação do ambiente. O terminal mostra o que o Gemini escreve e as ferramentas que ele usa. O Gemini informa só tokens, então o custo dele no gasto do mês é uma estimativa com os preços de lista do Gemini 3 Pro.',
    },
  ],
} satisfies ChangelogEntry;
