import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-1045-lines-inbox-viewer-copy-photo',
  date: '2026-12-31',
  title: {
    en: 'Lines and Inbox: copy a photo from the viewer',
    es: 'Lines e Inbox: copiar una foto desde el visor',
    pt: 'Lines e Inbox: copiar uma foto pelo visualizador',
  },
  items: [
    {
      product: 'groups',
      en: 'The photo viewer has Copy photo next to Download, as in the WhatsApp desktop app: the photo on screen goes to the clipboard, and Cmd+C or Ctrl+C does the same. A notice inside the viewer says it was copied. Videos and view once photos do not have it.',
      es: 'El visor de fotos tiene Copiar foto al lado de Descargar, como en la app de escritorio de WhatsApp: la foto que se ve va al portapapeles, y ⌘C o Ctrl+C hacen lo mismo. Un aviso dentro del visor dice que se copió. Los videos y las fotos de "ver una vez" no lo tienen.',
      pt: 'O visualizador de fotos tem Copiar foto ao lado de Baixar, como no app de desktop do WhatsApp: a foto que está na tela vai para a área de transferência, e ⌘C ou Ctrl+C fazem o mesmo. Um aviso dentro do visualizador diz que foi copiada. Vídeos e fotos de visualização única não têm a opção.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, Copy photo in the photo viewer puts the photo on the clipboard.',
      es: 'En los chats de WhatsApp, Copiar foto en el visor pone la foto en el portapapeles.',
      pt: 'Nas conversas do WhatsApp, Copiar foto no visualizador coloca a foto na área de transferência.',
    },
  ],
} satisfies ChangelogEntry;
