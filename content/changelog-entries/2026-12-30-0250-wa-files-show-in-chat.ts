import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0250-wa-files-show-in-chat',
  date: '2026-12-30',
  title: {
    en: 'Lines and Inbox: go from a shared document or link to its message',
    es: 'Lines e Inbox: de un documento o un link compartido a su mensaje',
    pt: 'Lines e Inbox: de um documento ou link compartilhado para a mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'In the Files tab of a chat, every document and link now has a "Show in chat" button at the end of its row. It takes you to the message where it was sent and marks it, so you can read what was said around it. The row itself still opens the file or the link. On a phone the panel closes so you can see the message.',
      es: 'En la pestaña Archivos de un chat, cada documento y cada link tiene ahora un botón "Mostrar en el chat" al final de su fila. Te lleva al mensaje donde se mandó y lo marca, así leés lo que se habló alrededor. La fila sigue abriendo el archivo o el link. En el teléfono el panel se cierra para que veas el mensaje.',
      pt: 'Na aba Arquivos de uma conversa, cada documento e cada link agora tem um botão "Mostrar na conversa" no fim da linha. Ele leva à mensagem em que foi enviado e a marca, para você ler o que foi dito em volta. A linha continua abrindo o arquivo ou o link. No celular o painel fecha para você ver a mensagem.',
    },
    {
      product: 'inbox',
      en: 'The same "Show in chat" button is in the Files tab of your WhatsApp chats in Inbox. If the message is older than what is loaded, the chat opens again around it.',
      es: 'El mismo botón "Mostrar en el chat" está en la pestaña Archivos de tus chats de WhatsApp en Inbox. Si el mensaje es más viejo que lo cargado, el chat se vuelve a abrir alrededor de él.',
      pt: 'O mesmo botão "Mostrar na conversa" está na aba Arquivos das suas conversas do WhatsApp no Inbox. Se a mensagem for mais antiga que o carregado, a conversa abre de novo em volta dela.',
    },
  ],
} satisfies ChangelogEntry;
