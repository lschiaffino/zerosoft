import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1930-lines-auto-replies',
  date: '2026-12-17',
  title: {
    en: 'Lines: greeting and away messages for each line',
    es: 'Lines: mensajes de bienvenida y ausencia para cada línea',
    pt: 'Lines: mensagens de saudação e ausência para cada linha',
  },
  items: [
    {
      product: 'groups',
      en: 'Each line can now send automatic messages like WhatsApp Business. Set them up in Settings › Quick replies: a greeting for people who write for the first time or after 14 days without messages, and an away message that goes always, outside your business hours or between two dates. They go out only in 1:1 chats, never in groups or to internal contacts, and not if someone on the team already replied. The chat keeps waiting for the team, and the thread shows that the message was automatic.',
      es: 'Cada línea ahora puede mandar mensajes automáticos como WhatsApp Business. Se configuran en Ajustes › Respuestas rápidas: una bienvenida para quien escribe por primera vez o después de 14 días sin mensajes, y un mensaje de ausencia que sale siempre, fuera del horario de atención o entre dos fechas. Salen solo en chats 1:1, nunca en grupos ni a contactos internos, y no si alguien del equipo ya contestó. El chat sigue esperando al equipo y el hilo muestra que el mensaje fue automático.',
      pt: 'Cada linha agora pode enviar mensagens automáticas como o WhatsApp Business. Elas são configuradas em Configurações › Respostas rápidas: uma saudação para quem escreve pela primeira vez ou depois de 14 dias sem mensagens, e uma mensagem de ausência que sai sempre, fora do horário de atendimento ou entre duas datas. Saem só em conversas 1:1, nunca em grupos nem para contatos internos, e não se alguém da equipe já respondeu. A conversa continua esperando a equipe e o histórico mostra que a mensagem foi automática.',
    },
  ],
} satisfies ChangelogEntry;
