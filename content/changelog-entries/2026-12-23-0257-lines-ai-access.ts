import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-0257-lines-ai-access',
  date: '2026-12-23',
  title: {
    en: 'Lines: admins choose who can use AI on chats',
    es: 'Lines: los admins eligen quién usa la IA en los chats',
    pt: 'Lines: os admins escolhem quem usa a IA nas conversas',
  },
  items: [
    {
      product: 'groups',
      en: 'Settings › Access has a new "AI over chats" option: everyone who sees the chat, only the owner and admins, or nobody. Whoever it leaves out no longer sees the AI tab, Help me write, summary or translation in the chat, the assistant stops reading or acting on Lines chats for them, and the server refuses those requests too. Rules an admin sets up, like AI that flags questions, keep working.',
      es: 'Ajustes › Acceso tiene una opción nueva, "IA sobre los chats": todos los que ven el chat, solo el dueño y los admins, o nadie. A quien queda afuera ya no le aparecen la pestaña IA, Ayudame a escribir, el resumen ni la traducción del chat, el asistente deja de leer y de actuar sobre los chats de Lines por esa persona, y el servidor también rechaza esos pedidos. Lo que configura un admin, como la IA que marca preguntas, sigue funcionando.',
      pt: 'Configurações › Acesso tem uma opção nova, "IA nas conversas": todos que veem a conversa, só o dono e os admins, ou ninguém. Para quem fica de fora não aparecem mais a aba IA, Me ajude a escrever, o resumo nem a tradução da conversa, o assistente deixa de ler e de agir nas conversas do Lines por essa pessoa, e o servidor também recusa esses pedidos. O que um admin configura, como a IA que marca perguntas, continua funcionando.',
    },
  ],
} satisfies ChangelogEntry;
