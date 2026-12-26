import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1700-crew-workspace-chat',
  date: '2026-12-25',
  title: {
    en: 'Crew: follow the agent as a chat',
    es: 'Crew: seguí al agente como un chat',
    pt: 'Crew: acompanhe o agente como um chat',
  },
  items: [
    {
      product: 'crew',
      en: 'Workspaces have a Chat tab. It shows the agent\'s session as a conversation: what you asked, what it replied and each tool it used, such as the files it edited and the commands it ran. Type below to message the agent without leaving the chat. It is the same session as the terminal, so you can switch between the two.',
      es: 'Los workspaces tienen una pestaña Chat. Muestra la sesión del agente como una conversación: lo que le pediste, lo que respondió y cada herramienta que usó, como los archivos que editó y los comandos que corrió. Escribí abajo para hablarle al agente sin salir del chat. Es la misma sesión que la terminal, así que podés pasar de una a otra.',
      pt: 'Os workspaces têm uma aba Chat. Ela mostra a sessão do agente como uma conversa: o que você pediu, o que ele respondeu e cada ferramenta que usou, como os arquivos que editou e os comandos que rodou. Escreva embaixo para falar com o agente sem sair do chat. É a mesma sessão do terminal, então você pode alternar entre os dois.',
    },
  ],
} satisfies ChangelogEntry;
