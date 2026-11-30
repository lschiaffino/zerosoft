import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-rec-webkit-capture',
  date: '2026-11-30',
  title: {
    en: 'Rec: recordings in Safari private windows, and macOS permissions explained',
    es: 'Rec: grabar en ventanas privadas de Safari, y los permisos de macOS explicados',
    pt: 'Rec: gravar em janelas privadas do Safari, e as permissões do macOS explicadas',
  },
  items: [
    {
      product: 'rec',
      en: 'In a Safari private window a recording ended in "Nothing was recorded" because the browser would not keep its parts. Now they are kept another way and the video uploads.',
      es: 'En una ventana privada de Safari una grabación terminaba en "No se grabó nada" porque el navegador no guardaba sus partes. Ahora se guardan de otra forma y el video se sube.',
      pt: 'Numa janela privada do Safari uma gravação terminava em "Nada foi gravado" porque o navegador não guardava as partes. Agora elas ficam guardadas de outro jeito e o vídeo é enviado.',
    },
    {
      product: 'rec',
      en: 'In the Mac app, when macOS has not allowed the camera, microphone, screen or computer audio, the recorder says which one, where to turn it on and that the app has to be reopened, with a button to the app permissions.',
      es: 'En la app de Mac, cuando macOS no dejó usar la cámara, el micrófono, la pantalla o el audio de la compu, el grabador dice cuál, dónde prenderlo y que hay que volver a abrir la app, con un botón a los permisos de la app.',
      pt: 'No app do Mac, quando o macOS não liberou a câmera, o microfone, a tela ou o áudio do computador, o gravador diz qual, onde ativar e que é preciso abrir o app de novo, com um botão para as permissões do app.',
    },
  ],
} satisfies ChangelogEntry;
