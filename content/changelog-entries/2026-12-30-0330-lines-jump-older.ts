import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0330-lines-jump-older',
  date: '2026-12-30',
  title: {
    en: 'Lines: older starred messages and notes open from the chat panel',
    es: 'Lines: los destacados y las notas viejas se abren desde el panel del chat',
    pt: 'Lines: destacadas e notas antigas abrem pelo painel da conversa',
  },
  items: [
    {
      product: 'groups',
      en: 'In the chat panel, a starred message, a note or a shared item older than what the chat has loaded used to only say "That message is older than what is loaded". Now Lines loads the earlier messages until it reaches it, scrolls there and marks it, the same way a search result does. Inbox already did this.',
      es: 'En el panel del chat, un mensaje destacado, una nota o algo compartido más viejo que lo cargado solo decía "Ese mensaje es más viejo que lo cargado". Ahora Lines carga los mensajes anteriores hasta llegar, va hasta ahí y lo marca, igual que con un resultado de la búsqueda. Inbox ya lo hacía.',
      pt: 'No painel da conversa, uma mensagem destacada, uma nota ou algo compartilhado mais antigo que o carregado só dizia "Essa mensagem é mais antiga que o carregado". Agora o Lines carrega as mensagens anteriores até chegar nela, rola até lá e a marca, como faz com um resultado da busca. O Inbox já fazia isso.',
    },
  ],
} satisfies ChangelogEntry;
