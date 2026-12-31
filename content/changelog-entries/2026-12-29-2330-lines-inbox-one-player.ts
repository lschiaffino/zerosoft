import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-2330-lines-inbox-one-player',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: one sound at a time',
    es: 'Lines e Inbox: un solo sonido a la vez',
    pt: 'Lines e Inbox: um som de cada vez',
  },
  items: [
    {
      product: 'groups',
      en: 'If a voice message was playing and you opened a video, both played at once. Now the voice message pauses when the video starts, like in WhatsApp. The same goes for audio and video files you play in the chat. GIFs, which have no sound, keep looping.',
      es: 'Si estaba sonando una nota de voz y abrías un video, sonaban los dos juntos. Ahora la nota de voz se pausa cuando arranca el video, como en WhatsApp. Lo mismo pasa con los audios y videos que reproducís en el chat. Los GIF, que no tienen sonido, siguen en bucle.',
      pt: 'Se uma mensagem de voz estava tocando e você abria um vídeo, os dois tocavam juntos. Agora a mensagem de voz pausa quando o vídeo começa, como no WhatsApp. O mesmo vale para os áudios e vídeos que você toca na conversa. Os GIFs, que não têm som, continuam em loop.',
    },
    {
      product: 'inbox',
      en: 'The same change applies to Inbox chats, including the audio and video players of other channels.',
      es: 'El mismo cambio vale para los chats de Inbox, también para los reproductores de audio y video de los otros canales.',
      pt: 'A mesma mudança vale para as conversas do Inbox, inclusive para os players de áudio e vídeo dos outros canais.',
    },
  ],
} satisfies ChangelogEntry;
