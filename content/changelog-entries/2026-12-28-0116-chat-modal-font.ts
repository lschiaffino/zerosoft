import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0116-chat-modal-font',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: the dialogs inside a chat use one font',
    es: 'Lines e Inbox: los cuadros dentro de un chat usan una sola letra',
    pt: 'Lines e Inbox: as caixas dentro de uma conversa usam uma só fonte',
  },
  items: [
    {
      product: 'groups',
      en: 'Dialogs opened from a chat, like Mute, Pin, Delete message, Poll or Event, showed their options in the WhatsApp font while the title and the buttons used the font of your look. The whole dialog now uses the font of your look.',
      es: 'Los cuadros que se abren desde un chat, como Silenciar, Fijar, Borrar mensaje, Encuesta o Evento, mostraban sus opciones con la letra de WhatsApp y el título y los botones con la de tu aspecto. Ahora todo el cuadro usa la letra de tu aspecto.',
      pt: 'As caixas abertas de uma conversa, como Silenciar, Fixar, Apagar mensagem, Enquete ou Evento, mostravam as opções com a fonte do WhatsApp e o título e os botões com a do seu visual. Agora a caixa inteira usa a fonte do seu visual.',
    },
    {
      product: 'inbox',
      en: 'The dialogs of a WhatsApp chat (Mute, Pin, Delete message, Poll, Event) use the font of your look in full, like the rest of the app.',
      es: 'Los cuadros de un chat de WhatsApp (Silenciar, Fijar, Borrar mensaje, Encuesta, Evento) usan entera la letra de tu aspecto, como el resto de la app.',
      pt: 'As caixas de uma conversa do WhatsApp (Silenciar, Fixar, Apagar mensagem, Enquete, Evento) usam inteira a fonte do seu visual, como o resto do app.',
    },
  ],
} satisfies ChangelogEntry;
