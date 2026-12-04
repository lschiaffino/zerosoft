import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-2054-wa-quote-media',
  date: '2026-12-04',
  title: {
    en: 'Lines and Inbox: replies to a photo, voice note, location or poll show what they quote, like WhatsApp Web',
    es: 'Lines e Inbox: una respuesta a una foto, nota de voz, ubicación o encuesta muestra qué cita, como WhatsApp Web',
    pt: 'Lines e Inbox: uma resposta a uma foto, nota de voz, localização ou enquete mostra o que cita, como no WhatsApp Web',
  },
  items: [
    {
      product: 'groups',
      en: 'The quote in a reply starts with the icon of what it quotes (photo, video, voice note, document, sticker, location, contact or poll), and a photo, video or sticker shows its thumbnail on the right. A quoted location, contact or poll used to show an empty line: it now shows the place, the contact or the question. The same goes for the reply bar above the message field.',
      es: 'La cita de una respuesta empieza con el ícono de lo que cita (foto, video, nota de voz, documento, sticker, ubicación, contacto o encuesta), y una foto, un video o un sticker muestran su miniatura a la derecha. Citar una ubicación, un contacto o una encuesta dejaba un renglón vacío: ahora dice el lugar, el contacto o la pregunta. Lo mismo en la barra de respuesta arriba del campo de mensaje.',
      pt: 'A citação de uma resposta começa com o ícone do que cita (foto, vídeo, nota de voz, documento, figurinha, localização, contato ou enquete), e uma foto, um vídeo ou uma figurinha mostram a miniatura à direita. Citar uma localização, um contato ou uma enquete deixava uma linha vazia: agora mostra o lugar, o contato ou a pergunta. O mesmo na barra de resposta acima do campo de mensagem.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox: the quote of a WhatsApp reply has the icon of what it quotes and the thumbnail of a photo, video or sticker.',
      es: 'Lo mismo en Inbox: la cita de una respuesta de WhatsApp tiene el ícono de lo que cita y la miniatura de una foto, un video o un sticker.',
      pt: 'O mesmo no Inbox: a citação de uma resposta de WhatsApp tem o ícone do que cita e a miniatura de uma foto, um vídeo ou uma figurinha.',
    },
  ],
} satisfies ChangelogEntry;
