import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2100-wa-format-whole-word',
  date: '2027-01-01',
  title: {
    en: 'Bold and italics on part of a word now format the whole word',
    es: 'Negrita y cursiva sobre parte de una palabra ahora toman la palabra entera',
    pt: 'Negrito e itálico em parte de uma palavra agora pegam a palavra inteira',
  },
  items: [
    {
      product: 'groups',
      en: 'If you selected only some letters of a word and pressed bold, italics, strikethrough or code, the message went out with the asterisks showing, because WhatsApp does not format half a word. Now the whole word gets the format. Bold on text that already had a bold part makes all of it bold, with no stray asterisks.',
      es: 'Si elegías solo algunas letras de una palabra y tocabas negrita, cursiva, tachado o código, el mensaje salía con los asteriscos a la vista, porque WhatsApp no da formato a media palabra. Ahora toma la palabra entera. Negrita sobre un texto que ya tenía una parte en negrita lo pone todo en negrita, sin asteriscos sueltos.',
      pt: 'Se você escolhia só algumas letras de uma palavra e tocava em negrito, itálico, tachado ou código, a mensagem saía com os asteriscos aparecendo, porque o WhatsApp não formata meia palavra. Agora a palavra inteira recebe o formato. Negrito em um texto que já tinha uma parte em negrito deixa tudo em negrito, sem asteriscos soltos.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, bold, italics, strikethrough and code on part of a word now format the whole word, so the message never goes out with the asterisks showing.',
      es: 'En los chats de WhatsApp, negrita, cursiva, tachado y código sobre parte de una palabra ahora toman la palabra entera, así el mensaje nunca sale con los asteriscos a la vista.',
      pt: 'Nas conversas do WhatsApp, negrito, itálico, tachado e código em parte de uma palavra agora pegam a palavra inteira, assim a mensagem nunca sai com os asteriscos aparecendo.',
    },
  ],
} satisfies ChangelogEntry;
