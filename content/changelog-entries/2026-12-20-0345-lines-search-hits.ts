import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-0345-lines-search-hits',
  date: '2026-12-20',
  title: {
    en: 'Lines and Inbox: search shows every matching message, the up arrow edits your last message',
    es: 'Lines e Inbox: la búsqueda muestra cada mensaje que coincide y la flecha arriba edita tu último mensaje',
    pt: 'Lines e Inbox: a busca mostra cada mensagem que coincide e a seta para cima edita sua última mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'The inbox search in Lines showed one message per chat, so an older match in the same chat was out of reach. Now each chat lists up to five matching messages, the newest on its row and the others under it, with the words you searched in bold. Picking one opens the chat on that message, loading older history to get there, like WhatsApp Web.',
      es: 'La búsqueda de la bandeja de Lines mostraba un mensaje por chat, así que otro más viejo del mismo chat quedaba fuera de alcance. Ahora cada chat lista hasta cinco mensajes que coinciden, el más nuevo en su fila y los otros debajo, con lo que buscaste en negrita. Elegir uno abre el chat en ese mensaje, cargando el historial anterior hasta llegar, como en WhatsApp Web.',
      pt: 'A busca da caixa do Lines mostrava uma mensagem por conversa, então outra mais antiga da mesma conversa ficava fora de alcance. Agora cada conversa lista até cinco mensagens que coincidem, a mais nova na sua linha e as outras abaixo, com o que você buscou em negrito. Escolher uma abre a conversa nessa mensagem, carregando o histórico anterior até chegar, como no WhatsApp Web.',
    },
    {
      product: 'groups',
      en: 'With the message field empty, the up arrow puts your last message back in the field to edit it, as in WhatsApp Web. On a phone, the field takes the width of the screen while you type: the emoji and attach buttons step aside and come back when the field is empty. And once you answer, the "unread messages" divider goes away.',
      es: 'Con el campo del mensaje vacío, la flecha arriba trae tu último mensaje al campo para editarlo, como en WhatsApp Web. En el teléfono, el campo ocupa el ancho de la pantalla mientras escribís: los botones de emojis y adjuntar se corren y vuelven cuando el campo queda vacío. Y cuando respondés, el separador de "mensajes no leídos" se va.',
      pt: 'Com o campo da mensagem vazio, a seta para cima traz sua última mensagem para o campo para editar, como no WhatsApp Web. No celular, o campo ocupa a largura da tela enquanto você digita: os botões de emojis e anexar saem do caminho e voltam quando o campo fica vazio. E quando você responde, o separador de "mensagens não lidas" some.',
    },
    {
      product: 'groups',
      en: 'In the chat list, a photo or video sent without text now reads Photo or Video with its icon. It used to show the file name.',
      es: 'En la lista de chats, una foto o un video sin texto ahora dice Foto o Video con su ícono. Antes mostraba el nombre del archivo.',
      pt: 'Na lista de conversas, uma foto ou um vídeo sem texto agora diz Foto ou Vídeo com seu ícone. Antes mostrava o nome do arquivo.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox WhatsApp chats: the up arrow edits your last message, on a phone the field takes the width of the screen while you type, and the "unread messages" divider goes away once you answer. A conversation also starts loading the moment you press its row, so it opens a little sooner.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox: la flecha arriba edita tu último mensaje, en el teléfono el campo ocupa el ancho de la pantalla mientras escribís, y el separador de "mensajes no leídos" se va cuando respondés. Además, una conversación empieza a cargar apenas apretás su fila, así abre un poco antes.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox: a seta para cima edita sua última mensagem, no celular o campo ocupa a largura da tela enquanto você digita, e o separador de "mensagens não lidas" some quando você responde. Além disso, uma conversa começa a carregar assim que você pressiona a linha dela, então abre um pouco antes.',
    },
  ],
} satisfies ChangelogEntry;
