import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-2010-inbox-wa-auto-replies',
  date: '2026-12-17',
  title: {
    en: 'Inbox: WhatsApp greeting and away messages',
    es: 'Inbox: mensajes de bienvenida y ausencia en WhatsApp',
    pt: 'Inbox: mensagens de saudação e ausência no WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'Each connected WhatsApp number can now send automatic messages like WhatsApp Business. Set them up in Settings: a greeting for people who write for the first time or after 14 days without messages, and an away message that goes always, outside your business hours or between two dates. They go out only in one-to-one chats, never to groups, your team or blocked chats, and not if you already replied. The message is marked as automatic in the chat, and the chat stays in To reply.',
      es: 'Cada número de WhatsApp conectado ahora puede mandar mensajes automáticos como WhatsApp Business. Se configuran en Ajustes: una bienvenida para quien escribe por primera vez o después de 14 días sin mensajes, y un mensaje de ausencia que sale siempre, fuera del horario de atención o entre dos fechas. Salen solo en chats de a dos, nunca a grupos, a tu equipo ni a chats bloqueados, y no si ya contestaste. El mensaje queda marcado como automático en el chat, y el chat sigue en Por responder.',
      pt: 'Cada número de WhatsApp conectado agora pode enviar mensagens automáticas como o WhatsApp Business. Elas são configuradas em Configurações: uma saudação para quem escreve pela primeira vez ou depois de 14 dias sem mensagens, e uma mensagem de ausência que sai sempre, fora do horário de atendimento ou entre duas datas. Saem só em conversas individuais, nunca para grupos, a sua equipe ou conversas bloqueadas, e não se você já respondeu. A mensagem fica marcada como automática na conversa, e a conversa continua em Para responder.',
    },
  ],
} satisfies ChangelogEntry;
