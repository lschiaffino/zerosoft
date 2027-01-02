import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-02-0900-wa-format-off-part',
  date: '2027-01-02',
  title: {
    en: 'Bold off on one word of a bold sentence',
    es: 'Sacarle la negrita a una palabra de una frase en negrita',
    pt: 'Tirar o negrito de uma palavra de uma frase em negrito',
  },
  items: [
    {
      product: 'groups',
      en: 'When a whole sentence was bold and you selected one word and pressed bold (or ⌘B) to turn it off, the message got extra asterisks, like "*hello *world**", and went out with them showing. Now only that word loses the bold and the rest keeps it. It works the same for italics, strikethrough and code. A selection that starts inside a bold part and goes past it makes all of it bold, and a word between two bold words joins them.',
      es: 'Si una frase entera estaba en negrita y elegías una palabra para sacársela con negrita (o ⌘B), el mensaje quedaba con asteriscos de más, como "*hola *mundo**", y salía con ellos a la vista. Ahora solo esa palabra pierde la negrita y el resto la mantiene. Funciona igual con cursiva, tachado y código. Si lo que elegís empieza adentro de una parte en negrita y sigue afuera, queda todo en negrita, y una palabra entre dos en negrita las junta.',
      pt: 'Se uma frase inteira estava em negrito e você escolhia uma palavra para tirar o negrito (ou ⌘B), a mensagem ficava com asteriscos a mais, como "*olá *mundo**", e saía com eles aparecendo. Agora só essa palavra perde o negrito e o resto continua. Funciona igual com itálico, tachado e código. Uma seleção que começa dentro de uma parte em negrito e vai além deixa tudo em negrito, e uma palavra entre duas em negrito junta as duas.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, pressing bold, italics, strikethrough or code on one word of a sentence that already has that format now takes it off just that word, instead of adding stray asterisks to the message.',
      es: 'En los chats de WhatsApp, tocar negrita, cursiva, tachado o código sobre una palabra de una frase que ya tiene ese formato ahora se lo saca solo a esa palabra, en vez de dejar asteriscos sueltos en el mensaje.',
      pt: 'Nas conversas do WhatsApp, tocar em negrito, itálico, tachado ou código em uma palavra de uma frase que já tem esse formato agora tira só dessa palavra, em vez de deixar asteriscos soltos na mensagem.',
    },
  ],
} satisfies ChangelogEntry;
