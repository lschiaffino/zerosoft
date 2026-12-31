import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-1530-wa-viewer-show-in-chat',
  date: '2026-12-30',
  title: {
    en: 'Lines and Inbox: go from a photo in the viewer to its message',
    es: 'Lines e Inbox: de una foto en el visor a su mensaje',
    pt: 'Lines e Inbox: de uma foto no visualizador para a mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'The photo and video viewer now has a "Show in chat" button next to Download, like WhatsApp Web. It closes the viewer and takes you to the message of the photo you are looking at, marked, even after moving through the viewer with the arrows. It works from the chat and from the Files tab; on a phone the panel closes so you can see the message.',
      es: 'El visor de fotos y videos tiene ahora un botón "Mostrar en el chat" al lado de Descargar, como WhatsApp Web. Cierra el visor y te lleva al mensaje de la foto que estás mirando, marcado, aunque hayas recorrido el visor con las flechas. Anda desde el chat y desde la pestaña Archivos; en el teléfono el panel se cierra para que veas el mensaje.',
      pt: 'O visualizador de fotos e vídeos agora tem um botão "Mostrar na conversa" ao lado de Baixar, como o WhatsApp Web. Ele fecha o visualizador e leva à mensagem da foto que você está vendo, marcada, mesmo depois de percorrer o visualizador com as setas. Funciona a partir da conversa e da aba Arquivos; no celular o painel fecha para você ver a mensagem.',
    },
    {
      product: 'inbox',
      en: 'The same "Show in chat" button is in the viewer of your WhatsApp chats in Inbox.',
      es: 'El mismo botón "Mostrar en el chat" está en el visor de tus chats de WhatsApp en Inbox.',
      pt: 'O mesmo botão "Mostrar na conversa" está no visualizador das suas conversas do WhatsApp no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
