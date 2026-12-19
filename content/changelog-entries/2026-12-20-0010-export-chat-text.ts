import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0010-export-chat-text',
  date: '2026-12-20',
  title: {
    en: 'Lines and Inbox: Export chat as text, like WhatsApp',
    es: 'Lines e Inbox: exportar chat como texto, como WhatsApp',
    pt: 'Lines e Inbox: exportar conversa como texto, como o WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'The menu of a WhatsApp chat has Export chat: it downloads the whole chat as a .txt file in the format WhatsApp uses ("[19/12/26, 14:05:33] Name: text"), in your language and time zone, with mentions by name. Files show as "<attached: name>", as in the WhatsApp export without media.',
      es: 'El menú de un chat de WhatsApp tiene Exportar chat: baja todo el chat en un .txt con el formato de WhatsApp ("[19/12/26, 14:05:33] Nombre: texto"), en tu idioma y tu zona horaria, con las menciones por nombre. Los archivos quedan como "<adjunto: nombre>", como en el export de WhatsApp sin archivos.',
      pt: 'O menu de uma conversa do WhatsApp tem Exportar conversa: baixa a conversa inteira num .txt no formato do WhatsApp ("[19/12/26, 14:05:33] Nome: texto"), no seu idioma e fuso horário, com as menções pelo nome. Os arquivos aparecem como "<anexado: nome>", como no export do WhatsApp sem mídia.',
    },
    {
      product: 'groups',
      en: 'Export chat, in the menu of the open chat and of a chat in the list, gives the same WhatsApp .txt, without internal notes and with hidden numbers kept hidden. The CSV with every message is still in the chat details. Only admins export, and it stays in the audit log.',
      es: 'Exportar chat, en el menú del chat abierto y en el de un chat de la lista, da el mismo .txt de WhatsApp, sin las notas internas y con los números ocultos todavía ocultos. El CSV con todos los mensajes sigue en los detalles del chat. Solo exportan los admins, y queda en el registro de auditoría.',
      pt: 'Exportar conversa, no menu da conversa aberta e no de uma conversa da lista, gera o mesmo .txt do WhatsApp, sem as notas internas e com os números ocultos ainda ocultos. O CSV com todas as mensagens continua nos detalhes da conversa. Só admins exportam, e isso fica no registro de auditoria.',
    },
  ],
} satisfies ChangelogEntry;
