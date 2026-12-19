import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1203-saved-reply-media',
  date: '2026-12-19',
  title: {
    en: 'Lines and Inbox: quick replies and snippets with a photo, video or document',
    es: 'Lines e Inbox: respuestas rápidas y snippets con foto, video o documento',
    pt: 'Lines e Inbox: respostas rápidas e snippets com foto, vídeo ou documento',
  },
  items: [
    {
      product: 'groups',
      en: 'A quick reply can carry a photo, a video or a document, like quick replies in WhatsApp Business (up to 4 MB). Add it in Settings › Quick replies; the list shows it with a clip. When you type /shortcut in a chat, the file opens in the attachment preview with the text as its caption, ready to send. The text can be empty if the file is enough.',
      es: 'Una respuesta rápida puede llevar una foto, un video o un documento, como las respuestas rápidas de WhatsApp Business (hasta 4 MB). Se agrega en Ajustes › Respuestas rápidas y la lista lo muestra con un clip. Al escribir /atajo en un chat, el archivo se abre en la vista previa de adjuntos con el texto como pie, listo para mandar. El texto puede quedar vacío si alcanza con el archivo.',
      pt: 'Uma resposta rápida pode levar uma foto, um vídeo ou um documento, como as respostas rápidas do WhatsApp Business (até 4 MB). Adicione em Configurações › Respostas rápidas; a lista mostra com um clipe. Ao digitar /atalho numa conversa, o arquivo abre na prévia de anexos com o texto como legenda, pronto para enviar. O texto pode ficar vazio se o arquivo bastar.',
    },
    {
      product: 'inbox',
      en: 'Snippets can carry a file too. In a WhatsApp chat it goes to the attachment preview with what you wrote as the caption; in an email it is added to the attachments. A shared snippet brings its file for the whole team.',
      es: 'Los snippets también pueden llevar un archivo. En un chat de WhatsApp va a la vista previa de adjuntos con lo escrito como pie; en un correo se suma a los adjuntos. Un snippet compartido trae su archivo para todo el equipo.',
      pt: 'Os snippets também podem levar um arquivo. Numa conversa de WhatsApp ele vai para a prévia de anexos com o que você escreveu como legenda; num e-mail entra nos anexos. Um snippet compartilhado traz o arquivo para toda a equipe.',
    },
  ],
} satisfies ChangelogEntry;
