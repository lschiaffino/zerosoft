import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-1845-wa-mute-durations',
  date: '2026-12-18',
  title: {
    en: 'Lines and Inbox: mute a chat for 8 hours, 1 week or always',
    es: 'Lines e Inbox: silenciar un chat 8 horas, 1 semana o siempre',
    pt: 'Lines e Inbox: silenciar uma conversa por 8 horas, 1 semana ou sempre',
  },
  items: [
    {
      product: 'groups',
      en: 'Mute notifications opens the same choice as WhatsApp Web: 8 hours, 1 week or always. It works from the chat menu, the chat list, the keyboard shortcut, /mute and a new switch in the chat details, which also says until when the chat stays muted. When the time is up, notifications come back on their own.',
      es: 'Silenciar avisos abre la misma elección que WhatsApp Web: 8 horas, 1 semana o siempre. Anda desde el menú del chat, la lista de chats, el atajo de teclado, /mute y una llave nueva en los detalles del chat, que además dice hasta cuándo queda silenciado. Cuando se cumple el plazo, los avisos vuelven solos.',
      pt: 'Silenciar avisos abre a mesma escolha do WhatsApp Web: 8 horas, 1 semana ou sempre. Funciona pelo menu da conversa, pela lista de conversas, pelo atalho de teclado, por /mute e por uma chave nova nos detalhes da conversa, que também diz até quando ela fica silenciada. Quando o prazo acaba, os avisos voltam sozinhos.',
    },
    {
      product: 'inbox',
      en: 'Besides 8 hours and a week, a chat can now be muted always, from its menu, the chat list and /mute. The contact info no longer shows a far-off end date for it.',
      es: 'Además de 8 horas y una semana, un chat ahora se puede silenciar siempre, desde su menú, la lista de chats y /mute. La info del contacto ya no muestra una fecha de fin lejana para eso.',
      pt: 'Além de 8 horas e uma semana, uma conversa agora pode ser silenciada sempre, pelo menu dela, pela lista de conversas e por /mute. A info do contato não mostra mais uma data de fim distante para isso.',
    },
  ],
} satisfies ChangelogEntry;
