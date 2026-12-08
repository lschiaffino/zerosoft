import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-2014-chat-search-side',
  date: '2026-12-08',
  title: {
    en: 'Lines and Inbox: search in a chat opens on the side',
    es: 'Lines e Inbox: buscar en un chat se abre al costado',
    pt: 'Lines e Inbox: buscar em uma conversa abre ao lado',
  },
  items: [
    {
      product: 'groups',
      en: 'Search messages (the magnifier in the chat header) used to cover the right side of the conversation and the message field, even on a wide screen. When there is room it now opens on the side, like WhatsApp Web: the conversation narrows, the message you jump to stays in view and you can keep typing. On a phone it still covers the chat. In group chats, a sender with a long name now keeps the name readable and shortens the phone number first.',
      es: 'Buscar mensajes (la lupa de la cabecera del chat) tapaba la parte derecha de la conversación y el campo de escribir, aun en una pantalla ancha. Cuando hay lugar ahora se abre al costado, como en WhatsApp Web: la conversación se angosta, el mensaje al que saltás queda a la vista y podés seguir escribiendo. En el teléfono sigue tapando el chat. En los grupos, cuando falta ancho, se acorta primero el teléfono de quien escribió y el nombre se lee entero.',
      pt: 'Buscar mensagens (a lupa do cabeçalho da conversa) cobria a parte direita da conversa e o campo de escrever, mesmo numa tela larga. Quando há espaço agora abre ao lado, como no WhatsApp Web: a conversa fica mais estreita, a mensagem para a qual você pula fica à vista e dá para continuar escrevendo. No celular continua cobrindo a conversa. Nos grupos, quando falta largura, o telefone de quem escreveu é encurtado primeiro e o nome fica legível.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp chats in Inbox: with room, search messages opens next to the conversation instead of on top of it.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox: con lugar, buscar mensajes se abre al lado de la conversación y no encima.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox: com espaço, buscar mensagens abre ao lado da conversa e não por cima.',
    },
  ],
} satisfies ChangelogEntry;
