import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-2040-inbox-ai-labels-whatsapp',
  date: '2026-12-11',
  title: {
    en: 'Inbox: folders sorted by AI now take WhatsApp chats too',
    es: 'Inbox: las carpetas que ordena la IA ahora también toman chats de WhatsApp',
    pt: 'Inbox: as pastas que a IA organiza agora também recebem conversas do WhatsApp',
  },
  items: [
    {
      product: 'inbox',
      en: 'A folder with an AI description now sorts WhatsApp chats as well as email. When a message comes in, AI reads the latest messages of that chat and files it in the folders that fit, with the label on the chat row. Skip the inbox archives the chat, also on the phone, and every new message in that chat is archived again without asking AI. AI looks at the same chat at most once every six hours, and taking a chat out of the folder by hand keeps it out. Also sort the last 50 now covers chats too.',
      es: 'Una carpeta con descripción para la IA ahora ordena chats de WhatsApp además de correo. Cuando llega un mensaje, la IA lee los últimos mensajes de ese chat y lo pone en las carpetas que encajan, con la etiqueta en la fila del chat. Saltear la bandeja archiva el chat, también en el teléfono, y cada mensaje nuevo de ese chat se vuelve a archivar sin preguntarle a la IA. La IA mira el mismo chat como mucho una vez cada seis horas, y si sacás un chat de la carpeta a mano no vuelve. Ordenar también los últimos 50 ahora incluye los chats.',
      pt: 'Uma pasta com descrição para a IA agora organiza conversas do WhatsApp além de e-mail. Quando chega uma mensagem, a IA lê as últimas mensagens dessa conversa e a coloca nas pastas que combinam, com a etiqueta na linha da conversa. Pular a caixa de entrada arquiva a conversa, também no celular, e cada mensagem nova dessa conversa é arquivada de novo sem perguntar à IA. A IA olha a mesma conversa no máximo uma vez a cada seis horas, e se você tirar uma conversa da pasta à mão ela não volta. Organizar também os últimos 50 agora inclui as conversas.',
    },
  ],
} satisfies ChangelogEntry;
