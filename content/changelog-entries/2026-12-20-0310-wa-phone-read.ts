import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0310-wa-phone-read',
  date: '2026-12-20',
  title: {
    en: 'Lines and Inbox: what you read on the phone is read here too',
    es: 'Lines e Inbox: lo que leés en el teléfono queda leído acá',
    pt: 'Lines e Inbox: o que você lê no celular fica lido aqui',
  },
  items: [
    {
      product: 'groups',
      en: 'A chat you had already read on the phone kept its unread count in Lines until someone opened or answered it. Now opening a 1:1 chat on the phone clears the count here within seconds, and "Mark as read" or "Mark as unread" on the phone does the same for chats and groups. A group you only read on the phone still stays unread here: WhatsApp does not report that to linked devices.',
      es: 'Un chat que ya habías leído en el teléfono seguía con sus no leídos en Lines hasta que alguien lo abría o lo respondía. Ahora abrir un chat 1:1 en el teléfono le saca la cuenta acá en segundos, y "Marcar como leído" o "Marcar como no leído" en el teléfono hace lo mismo en chats y grupos. Un grupo que solo leíste en el teléfono todavía sigue sin leer acá: WhatsApp no se lo avisa a los dispositivos vinculados.',
      pt: 'Uma conversa que você já tinha lido no celular continuava com as não lidas no Lines até alguém abrir ou responder. Agora abrir uma conversa 1:1 no celular zera a contagem aqui em segundos, e "Marcar como lida" ou "Marcar como não lida" no celular faz o mesmo em conversas e grupos. Um grupo que você só leu no celular ainda continua não lido aqui: o WhatsApp não avisa isso aos dispositivos vinculados.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: a WhatsApp chat you read on the phone stops showing as unread here, without reloading, and marking it read or unread on the phone carries over.',
      es: 'Lo mismo en Inbox: un chat de WhatsApp que leíste en el teléfono deja de aparecer sin leer acá, sin recargar, y marcarlo como leído o no leído en el teléfono se refleja.',
      pt: 'O mesmo no Inbox: uma conversa do WhatsApp que você leu no celular deixa de aparecer como não lida aqui, sem recarregar, e marcar como lida ou não lida no celular se reflete.',
    },
  ],
} satisfies ChangelogEntry;
