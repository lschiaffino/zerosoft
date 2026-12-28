import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-12-1339-lines-inbox-gif-evolution',
  date: '2026-12-12',
  title: {
    en: 'Lines and Inbox: GIFs arrive as GIFs on lines connected by QR',
    es: 'Lines e Inbox: los GIF llegan como GIF en las líneas conectadas por QR',
    pt: 'Lines e Inbox: os GIFs chegam como GIF nas linhas conectadas por QR',
  },
  items: [
    {
      product: 'groups',
      en: 'A GIF from the GIFs tab, or one you forward, reaches the other phone as a WhatsApp GIF: muted, on a loop and with the GIF mark. Before, lines connected by QR sent it as a regular video. It needs our WhatsApp server updated. Not tried with a real phone yet.',
      es: 'Un GIF de la pestaña GIF, o uno que reenviás, llega al otro teléfono como GIF de WhatsApp: sin sonido, en bucle y con la marca GIF. Antes, las líneas conectadas por QR lo mandaban como video común. Necesita nuestro servidor de WhatsApp actualizado. Todavía no está probado con un teléfono real.',
      pt: 'Um GIF da aba GIFs, ou um que você encaminha, chega ao outro celular como GIF do WhatsApp: sem som, em loop e com a marca GIF. Antes, as linhas conectadas por QR enviavam como vídeo comum. Precisa do nosso servidor de WhatsApp atualizado. Ainda não foi testado com um celular real.',
    },
    {
      product: 'inbox',
      en: 'The same in the WhatsApp chats of Inbox.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox.',
      pt: 'O mesmo nas conversas do WhatsApp do Inbox.',
    },
  ],
} satisfies ChangelogEntry;
