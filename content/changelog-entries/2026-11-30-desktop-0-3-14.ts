import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-desktop-0-3-14',
  date: '2026-11-30',
  title: {
    en: 'Desktop 0.3.14: starting a Rec recording no longer opens System Settings',
    es: 'Escritorio 0.3.14: empezar a grabar con Rec ya no abre los Ajustes del Sistema',
    pt: 'Desktop 0.3.14: começar a gravar com o Rec não abre mais os Ajustes do Sistema',
  },
  items: [
    {
      product: 'rec',
      en: 'Version 0.3.14 of the desktop app arrives as an automatic update. On a Mac without the Screen Recording permission, pressing Start recording in Rec used to open System Settings by itself, on top of the screen picker. Now the recording goes on with your microphone, and the notice says where to turn the permission on, with a button to the app permissions.',
      es: 'La versión 0.3.14 de la app de escritorio llega como actualización automática. En una Mac sin el permiso de Grabación de pantalla, tocar Empezar a grabar en Rec abría solos los Ajustes del Sistema, encima del selector de pantalla. Ahora la grabación sigue con tu micrófono y el aviso dice dónde prender el permiso, con un botón a los permisos de la app.',
      pt: 'A versão 0.3.14 do app para desktop chega como atualização automática. Num Mac sem a permissão de Gravação de Tela, tocar em Começar a gravar no Rec abria sozinho os Ajustes do Sistema, por cima do seletor de tela. Agora a gravação segue com o seu microfone e o aviso diz onde ativar a permissão, com um botão para as permissões do app.',
    },
  ],
} satisfies ChangelogEntry;
