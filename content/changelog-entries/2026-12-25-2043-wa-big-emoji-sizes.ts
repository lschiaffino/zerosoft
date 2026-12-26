import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2043-wa-big-emoji-sizes',
  date: '2026-12-25',
  title: {
    en: 'Lines and Inbox: emoji-only messages sized like WhatsApp',
    es: 'Lines e Inbox: los mensajes de solo emojis con el tamaño de WhatsApp',
    pt: 'Lines e Inbox: mensagens só com emojis no tamanho do WhatsApp',
  },
  items: [
    {
      product: 'groups',
      en: 'A message with one to three emojis and nothing else shows large and without a bubble, as on WhatsApp: a single emoji is the largest, two are a bit smaller and three smaller still. Flags, keycaps, skin tones and joined emojis such as a family count as one, so 🇦🇷 alone now shows large too.',
      es: 'Un mensaje con uno a tres emojis y nada más se ve grande y sin burbuja, como en WhatsApp: un emoji solo es el más grande, dos un poco menos y tres un poco menos todavía. Las banderas, las teclas, los tonos de piel y los emojis unidos como una familia cuentan como uno, así que 🇦🇷 solo ahora también se ve grande.',
      pt: 'Uma mensagem com um a três emojis e mais nada aparece grande e sem balão, como no WhatsApp: um emoji sozinho é o maior, dois ficam um pouco menores e três menores ainda. Bandeiras, teclas, tons de pele e emojis unidos como uma família contam como um, então 🇦🇷 sozinho agora também aparece grande.',
    },
    {
      product: 'inbox',
      en: 'WhatsApp chats in Inbox size emoji-only messages the same way: one emoji largest, then two, then three, with flags and joined emojis counted as one.',
      es: 'Los chats de WhatsApp en Inbox muestran los mensajes de solo emojis con el mismo tamaño: un emoji el más grande, después dos, después tres, con banderas y emojis unidos contados como uno.',
      pt: 'As conversas de WhatsApp no Inbox mostram as mensagens só com emojis do mesmo jeito: um emoji o maior, depois dois, depois três, com bandeiras e emojis unidos contados como um.',
    },
  ],
} satisfies ChangelogEntry;
