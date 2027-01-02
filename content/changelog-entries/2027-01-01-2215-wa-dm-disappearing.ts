import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2215-wa-dm-disappearing',
  date: '2027-01-01',
  title: {
    en: 'Lines and Inbox: disappearing messages in one on one chats',
    es: 'Lines e Inbox: mensajes temporales en chats 1:1',
    pt: 'Lines e Inbox: mensagens temporárias em conversas 1:1',
  },
  items: [
    {
      product: 'groups',
      en: 'As in the contact info on WhatsApp, the details of a one on one chat have Disappearing messages: off, 24 hours, 7 days or 90 days. The change goes to WhatsApp and leaves the notice in the chat. Messages sent or received afterwards are deleted here when their time is up; starred ones stay. It needs the updated WhatsApp server: until then, a change shows the reason and goes back.',
      es: 'Como en la info del contacto de WhatsApp, los detalles de un chat 1:1 tienen Mensajes temporales: desactivados, 24 horas, 7 días o 90 días. El cambio sale a WhatsApp y deja el aviso en el chat. Lo que se manda o llega después se borra acá cuando se cumple su tiempo; los destacados se quedan. Necesita el servidor de WhatsApp actualizado: hasta entonces, un cambio muestra el motivo y vuelve atrás.',
      pt: 'Como na info do contato do WhatsApp, os detalhes de uma conversa 1:1 têm Mensagens temporárias: desativadas, 24 horas, 7 dias ou 90 dias. A mudança vai para o WhatsApp e deixa o aviso na conversa. O que é enviado ou chega depois é apagado aqui quando o tempo acaba; as favoritas ficam. Precisa do servidor de WhatsApp atualizado: até lá, uma mudança mostra o motivo e volta atrás.',
    },
    {
      product: 'inbox',
      en: 'The same in the contact info of WhatsApp chats in Inbox, under the notification tone.',
      es: 'Lo mismo en la info del contacto de los chats de WhatsApp de Inbox, debajo del tono de notificación.',
      pt: 'O mesmo na info do contato das conversas de WhatsApp do Inbox, abaixo do tom de notificação.',
    },
  ],
} satisfies ChangelogEntry;
