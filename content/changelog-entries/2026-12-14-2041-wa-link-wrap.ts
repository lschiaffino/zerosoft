import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-14-2041-wa-link-wrap',
  date: '2026-12-14',
  title: {
    en: 'Lines and Inbox: links in messages no longer split in the middle',
    es: 'Lines e Inbox: los links de los mensajes ya no se cortan a la mitad',
    pt: 'Lines e Inbox: os links das mensagens não se cortam mais no meio',
  },
  items: [
    {
      product: 'groups',
      en: 'A link in a WhatsApp message now wraps like on WhatsApp Web: when it fits on a line it moves whole to the next one instead of breaking at any letter. A link longer than the bubble is still cut so it stays inside.',
      es: 'Un link en un mensaje de WhatsApp ahora corta como en WhatsApp Web: si entra en un renglón pasa entero al siguiente en lugar de partirse en cualquier letra. Un link más largo que la burbuja se sigue cortando para que no se salga.',
      pt: 'Um link numa mensagem do WhatsApp agora quebra como no WhatsApp Web: se cabe numa linha passa inteiro para a seguinte em vez de se partir em qualquer letra. Um link mais longo que o balão continua sendo cortado para não sair dele.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp chats in Inbox: a link that fits on a line is no longer split across two.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox: un link que entra en un renglón ya no se parte en dos.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox: um link que cabe numa linha não se parte mais em duas.',
    },
  ],
} satisfies ChangelogEntry;
