import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-1141-chat-typing-slow-network',
  date: '2026-12-16',
  title: {
    en: 'Lines and Inbox: typing right after opening a chat works on a slow connection',
    es: 'Lines e Inbox: escribir apenas abrís un chat anda con una conexión lenta',
    pt: 'Lines e Inbox: digitar logo depois de abrir uma conversa funciona com uma conexão lenta',
  },
  items: [
    {
      product: 'groups',
      en: 'On a slow connection, what you typed in a chat you had just opened could disappear for a moment and Enter did not send it. The styles of the panels that load later now come with the chat, so the text stays and Enter sends it.',
      es: 'Con una conexión lenta, lo que escribías en un chat recién abierto podía desaparecer un momento y Enter no lo mandaba. Los estilos de los paneles que se cargan después ahora llegan con el chat: el texto queda y Enter lo manda.',
      pt: 'Com uma conexão lenta, o que você digitava numa conversa recém-aberta podia sumir por um momento e o Enter não enviava. Os estilos dos painéis que carregam depois agora chegam com a conversa: o texto fica e o Enter envia.',
    },
    {
      product: 'inbox',
      en: 'The same fix for WhatsApp chats in Inbox.',
      es: 'El mismo arreglo para los chats de WhatsApp en Inbox.',
      pt: 'A mesma correção para as conversas de WhatsApp no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
