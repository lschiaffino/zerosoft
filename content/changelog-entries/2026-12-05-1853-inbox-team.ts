import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-05-1853-inbox-team',
  date: '2026-12-05',
  title: {
    en: 'Inbox: share a conversation with your team and comment on it',
    es: 'Inbox: compartí una conversación con tu equipo y comentala',
    pt: 'Inbox: compartilhe uma conversa com sua equipe e comente',
  },
  items: [
    {
      product: 'inbox',
      en: 'The new Team tab of an email thread or a WhatsApp chat shares it with people from your workspace, one by one. Only you, as its owner, can share it, and you can stop sharing at any time.',
      es: 'La nueva pestaña Equipo de un hilo de correo o un chat de WhatsApp lo comparte con personas de tu workspace, de a una. Solo vos, que sos dueño, lo podés compartir, y podés dejar de compartirlo cuando quieras.',
      pt: 'A nova aba Equipe de um e-mail ou de uma conversa do WhatsApp compartilha com pessoas do seu workspace, uma por uma. Só você, que é dono, pode compartilhar, e pode parar quando quiser.',
    },
    {
      product: 'inbox',
      en: 'Whoever receives it finds it in Shared with me, reads the messages and comments with @mentions. Mentions and new comments arrive as notices. Comments stay inside the team: they never go to the customer and the AI does not use them.',
      es: 'Quien lo recibe lo encuentra en Compartidos conmigo, lee los mensajes y comenta con @menciones. Las menciones y los comentarios nuevos llegan como avisos. Los comentarios quedan en el equipo: nunca le llegan al cliente y la IA no los usa.',
      pt: 'Quem recebe encontra em Compartilhados comigo, lê as mensagens e comenta com @menções. Menções e comentários novos chegam como avisos. Os comentários ficam na equipe: nunca chegam ao cliente e a IA não os usa.',
    },
  ],
} satisfies ChangelogEntry;
