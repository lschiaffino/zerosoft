import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1700-wa-search-snippet-format',
  date: '2026-12-28',
  title: {
    en: 'Lines and Inbox: search results without formatting marks',
    es: 'Lines e Inbox: resultados de búsqueda sin las marcas de formato',
    pt: 'Lines e Inbox: resultados da busca sem as marcas de formatação',
  },
  items: [
    {
      product: 'groups',
      en: 'Search results showed the WhatsApp formatting marks as typed, so a bold word read *invoice* with asterisks, and italics kept their underscores. The chat list already hid them. Now the results do too, in the chat list search, the extra matches under each chat and the search inside a chat. The word you looked for is still highlighted.',
      es: 'Los resultados de la búsqueda mostraban las marcas de formato de WhatsApp tal como se escribieron: una palabra en negrita se leía *factura* con asteriscos, y la cursiva conservaba los guiones bajos. La lista de chats ya las ocultaba. Ahora los resultados también, en la búsqueda de la lista, en los otros mensajes que aparecen debajo de cada chat y en la búsqueda dentro de un chat. Lo que buscaste sigue resaltado.',
      pt: 'Os resultados da busca mostravam as marcas de formatação do WhatsApp do jeito que foram digitadas: uma palavra em negrito aparecia como *fatura*, com asteriscos, e o itálico mantinha os sublinhados. A lista de conversas já as escondia. Agora os resultados também, na busca da lista, nas outras mensagens que aparecem embaixo de cada conversa e na busca dentro de uma conversa. O que você procurou continua destacado.',
    },
    {
      product: 'inbox',
      en: 'WhatsApp search results, in the list and inside a chat, no longer show formatting marks such as asterisks and underscores. Email results are unchanged.',
      es: 'Los resultados de búsqueda de WhatsApp, en la lista y dentro de un chat, ya no muestran marcas de formato como asteriscos y guiones bajos. Los resultados de correo no cambian.',
      pt: 'Os resultados da busca do WhatsApp, na lista e dentro de uma conversa, não mostram mais marcas de formatação como asteriscos e sublinhados. Os resultados de e-mail não mudam.',
    },
  ],
} satisfies ChangelogEntry;
