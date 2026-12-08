import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-lines-phone-name',
  date: '2026-12-08',
  title: {
    en: 'Lines: chats without a name show the number formatted, like Inbox',
    es: 'Lines: los chats sin nombre muestran el número con formato, como Inbox',
    pt: 'Lines: conversas sem nome mostram o número formatado, como no Inbox',
  },
  items: [
    {
      product: 'groups',
      en: 'A one to one chat without a saved name showed its number with all the digits together (+5491170000123). It now reads like WhatsApp Web and Inbox (+54 9 11 7000-0123) in the chat list, the chat header, its details and the block option. People who cannot see numbers still see them masked.',
      es: 'Un chat 1:1 sin nombre guardado mostraba su número con todos los dígitos pegados (+5491170000123). Ahora se lee como en WhatsApp Web e Inbox (+54 9 11 7000-0123) en la lista de chats, el encabezado del chat, sus detalles y la opción de bloquear. Quien no ve los números los sigue viendo enmascarados.',
      pt: 'Uma conversa 1:1 sem nome salvo mostrava o número com todos os dígitos juntos (+5491170000123). Agora aparece como no WhatsApp Web e no Inbox (+54 9 11 7000-0123) na lista de conversas, no cabeçalho, nos detalhes e na opção de bloquear. Quem não vê os números continua vendo-os mascarados.',
    },
  ],
} satisfies ChangelogEntry;
