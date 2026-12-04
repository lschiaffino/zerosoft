import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1513-wa-retro-emoji-menu',
  date: '2026-12-04',
  title: {
    en: 'Lines and Inbox in Retro: square emoji tabs and message menu',
    es: 'Lines e Inbox en Retro: pestañas de emoji y menú del mensaje cuadrados',
    pt: 'Lines e Inbox no Retrô: abas de emoji e menu da mensagem quadrados',
  },
  items: [
    {
      product: 'groups',
      en: 'With the Retro look, the Emoji, GIFs and Stickers tabs and the emoji search kept rounded corners inside a square window. They are now buttons and a sunken field like the rest of Retro. The highlighted option in a message menu also follows the look: square in Retro, almost square in Lines, as before in Classic and Liquid.',
      es: 'Con el aspecto Retro, las pestañas Emoji, GIFs y Stickers y el buscador de emojis tenían esquinas redondeadas dentro de una ventana cuadrada. Ahora son botones y un campo hundido como el resto de Retro. La opción marcada del menú de un mensaje también sigue el aspecto: cuadrada en Retro, casi cuadrada en Líneas, igual que antes en Clásico y Líquido.',
      pt: 'Com a aparência Retrô, as abas Emoji, GIFs e Figurinhas e a busca de emojis tinham cantos arredondados dentro de uma janela quadrada. Agora são botões e um campo afundado como o resto do Retrô. A opção destacada no menu de uma mensagem também segue a aparência: quadrada no Retrô, quase quadrada no Linhas, como antes no Clássico e no Líquido.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox chats.',
      es: 'Lo mismo en los chats de Inbox.',
      pt: 'O mesmo nas conversas do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
