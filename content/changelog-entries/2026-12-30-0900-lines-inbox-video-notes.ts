import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-0900-lines-inbox-video-notes',
  date: '2026-12-30',
  title: {
    en: 'Lines and Inbox: video messages show round, like WhatsApp',
    es: 'Lines e Inbox: los mensajes de video se ven redondos, como en WhatsApp',
    pt: 'Lines e Inbox: as mensagens de vídeo aparecem redondas, como no WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'A video message (the round video you record by holding the camera button in WhatsApp) used to show as a regular video in a box. Now it shows as a circle with no bubble, with its length below. A click plays it right there, with sound, and another click pauses it. A ring around it shows how much has played. A regular video sent right after it no longer joins it in an album.',
      es: 'Un mensaje de video (el video redondo que se graba manteniendo apretada la cámara en WhatsApp) se veía como un video común en una caja. Ahora se ve como un círculo sin burbuja, con lo que dura abajo. Un clic lo reproduce ahí mismo, con sonido, y otro clic lo pausa. Un anillo alrededor muestra cuánto se reprodujo. Un video común que llega justo después ya no se junta con él en un álbum.',
      pt: 'Uma mensagem de vídeo (o vídeo redondo que se grava segurando o botão da câmera no WhatsApp) aparecia como um vídeo comum numa caixa. Agora aparece como um círculo sem balão, com a duração embaixo. Um clique reproduz ali mesmo, com som, e outro clique pausa. Um anel em volta mostra quanto já foi reproduzido. Um vídeo comum que chega logo depois não se junta mais a ele num álbum.',
    },
    {
      product: 'inbox',
      en: 'WhatsApp chats in Inbox show video messages the same way: round, without a bubble, and they play in place.',
      es: 'Los chats de WhatsApp en Inbox muestran los mensajes de video igual: redondos, sin burbuja, y se reproducen ahí mismo.',
      pt: 'Os chats de WhatsApp no Inbox mostram as mensagens de vídeo do mesmo jeito: redondas, sem balão, e elas tocam ali mesmo.',
    },
  ],
} satisfies ChangelogEntry;
