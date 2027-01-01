import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-1625-wa-voice-speed-keys',
  date: '2027-01-01',
  title: {
    en: 'Lines and Inbox: Shift+. and Shift+, change the voice message speed',
    es: 'Lines e Inbox: Shift+. y Shift+, cambian la velocidad de la nota de voz',
    pt: 'Lines e Inbox: Shift+. e Shift+, mudam a velocidade da mensagem de voz',
  },
  items: [
    {
      product: 'groups',
      en: 'As on WhatsApp Web, while a voice message plays, Shift+. speeds it up and Shift+, slows it down (1×, 1.5× and 2×). The speed you pick stays for the next ones. In the message field the keys still type. Both shortcuts are in the WhatsApp Web shortcut list.',
      es: 'Como en WhatsApp Web, mientras suena una nota de voz, Shift+. la acelera y Shift+, la frena (1×, 1,5× y 2×). La velocidad que elegís queda para las siguientes. En el campo del mensaje las teclas escriben como siempre. Los dos atajos están en la lista de atajos de WhatsApp Web.',
      pt: 'Como no WhatsApp Web, enquanto uma mensagem de voz toca, Shift+. acelera e Shift+, desacelera (1×, 1,5× e 2×). A velocidade escolhida fica para as próximas. No campo da mensagem as teclas escrevem normalmente. Os dois atalhos estão na lista de atalhos do WhatsApp Web.',
    },
    {
      product: 'inbox',
      en: 'The same in WhatsApp chats in Inbox: Shift+. and Shift+, change the speed of the voice message that plays, and the help (?) lists both shortcuts.',
      es: 'Lo mismo en los chats de WhatsApp de Inbox: Shift+. y Shift+, cambian la velocidad de la nota de voz que suena, y la ayuda (?) muestra los dos atajos.',
      pt: 'O mesmo nas conversas de WhatsApp do Inbox: Shift+. e Shift+, mudam a velocidade da mensagem de voz que toca, e a ajuda (?) mostra os dois atalhos.',
    },
  ],
} satisfies ChangelogEntry;
