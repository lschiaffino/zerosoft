import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1541-inbox-sent-view',
  date: '2026-12-23',
  title: {
    en: 'Inbox: a Sent view',
    es: 'Inbox: una vista Enviados',
    pt: 'Inbox: uma visão Enviados',
  },
  items: [
    {
      product: 'inbox',
      en: 'Sent, in the sidebar and in ⌘K, lists the emails and WhatsApp chats where you wrote, newest reply first, including archived and done ones. Threads where your message is the last one are marked Awaiting reply.',
      es: 'Enviados, en la barra lateral y en ⌘K, lista los correos y chats de WhatsApp donde escribiste, del último que respondiste al más viejo, incluidos los archivados y hechos. Los hilos donde tu mensaje es el último dicen Espera respuesta.',
      pt: 'Enviados, na barra lateral e no ⌘K, lista os e-mails e chats de WhatsApp onde você escreveu, da última resposta para a mais antiga, incluindo os arquivados e feitos. As conversas onde a sua mensagem é a última dizem Aguarda resposta.',
    },
  ],
} satisfies ChangelogEntry;
