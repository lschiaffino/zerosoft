import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0910-inbox-preview-lid-names',
  date: '2026-11-29',
  title: {
    en: 'Inbox: the chat list names mentions the same way the chat does',
    es: 'Inbox: la lista de chats nombra las menciones igual que el chat',
    pt: 'Inbox: a lista de conversas nomeia as menções do mesmo jeito que a conversa',
  },
  items: [
    {
      product: 'inbox',
      en: 'When a group message mentions someone who only shows up by their WhatsApp id, the chat list preview, search results, starred messages and the assistant now use the name of your chat with that person, the same name the message shows, instead of their phone number.',
      es: 'Cuando un mensaje de un grupo menciona a alguien que solo aparece por su id de WhatsApp, la vista previa de la lista, la búsqueda, los destacados y el asistente ahora usan el nombre de tu chat con esa persona, el mismo que muestra el mensaje, en lugar de su teléfono.',
      pt: 'Quando uma mensagem de grupo menciona alguém que só aparece pelo id do WhatsApp, a prévia da lista, a busca, as mensagens favoritas e o assistente agora usam o nome da sua conversa com essa pessoa, o mesmo que a mensagem mostra, em vez do telefone.',
    },
  ],
} satisfies ChangelogEntry;
