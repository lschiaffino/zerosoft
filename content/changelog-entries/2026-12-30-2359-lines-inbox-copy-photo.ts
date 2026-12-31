import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-30-2359-lines-inbox-copy-photo',
  date: '2026-12-30',
  title: {
    en: 'Lines and Inbox: copy a photo from the message menu',
    es: 'Lines e Inbox: copiar una foto desde el menú del mensaje',
    pt: 'Lines e Inbox: copiar uma foto pelo menu da mensagem',
  },
  items: [
    {
      product: 'groups',
      en: 'The menu of a photo message has Copy photo, as in the WhatsApp desktop app: the photo goes to the clipboard, ready to paste into another chat, an email or a document. Copy still copies the caption. A view once photo and a deleted message do not have it.',
      es: 'El menú de un mensaje con foto tiene Copiar foto, como en la app de escritorio de WhatsApp: la foto va al portapapeles, lista para pegarla en otro chat, un mail o un documento. Copiar sigue copiando el texto de la foto. Una foto de "ver una vez" y un mensaje borrado no la tienen.',
      pt: 'O menu de uma mensagem com foto tem Copiar foto, como no app de desktop do WhatsApp: a foto vai para a área de transferência, pronta para colar em outra conversa, um email ou um documento. Copiar continua copiando a legenda. Uma foto de visualização única e uma mensagem apagada não têm a opção.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, Copy photo in the message menu puts the photo on the clipboard.',
      es: 'En los chats de WhatsApp, Copiar foto en el menú del mensaje pone la foto en el portapapeles.',
      pt: 'Nas conversas do WhatsApp, Copiar foto no menu da mensagem coloca a foto na área de transferência.',
    },
  ],
} satisfies ChangelogEntry;
