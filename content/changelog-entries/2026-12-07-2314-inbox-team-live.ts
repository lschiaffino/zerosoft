import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-inbox-team-live',
  date: '2026-12-07',
  title: {
    en: 'Inbox: team comments show up live',
    es: 'Inbox: los comentarios del equipo aparecen en vivo',
    pt: 'Inbox: os comentários da equipe aparecem ao vivo',
  },
  items: [
    {
      product: 'inbox',
      en: 'The Team tab of an email or WhatsApp chat, and Shared with me, update on their own while you look at them, like Front: a comment from someone else shows up within seconds, without opening the conversation again, and new messages show up in a shared conversation. What you are typing stays in the field. If the owner stops sharing while you read, the conversation closes with a notice.',
      es: 'La pestaña Equipo de un correo o un chat de WhatsApp, y Compartidos conmigo, se actualizan solas mientras las mirás, como en Front: el comentario de otra persona aparece en segundos, sin volver a abrir la conversación, y los mensajes nuevos aparecen en una conversación compartida. Lo que estás escribiendo queda en el campo. Si la dueña deja de compartirla mientras la leés, la conversación se cierra con un aviso.',
      pt: 'A aba Equipe de um e-mail ou de uma conversa do WhatsApp, e Compartilhados comigo, se atualizam sozinhas enquanto você olha, como no Front: o comentário de outra pessoa aparece em segundos, sem abrir a conversa de novo, e as mensagens novas aparecem numa conversa compartilhada. O que você está escrevendo fica no campo. Se a dona parar de compartilhar enquanto você lê, a conversa fecha com um aviso.',
    },
  ],
} satisfies ChangelogEntry;
