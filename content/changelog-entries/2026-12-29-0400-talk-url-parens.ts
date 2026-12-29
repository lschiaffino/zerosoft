import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0400-talk-url-parens',
  date: '2026-12-29',
  title: {
    en: 'Talk: links with parentheses keep working at the end of a sentence',
    es: 'Talk: los links con paréntesis andan al final de una oración',
    pt: 'Talk: links com parênteses funcionam no fim de uma frase',
  },
  items: [
    {
      product: 'talk',
      en: 'A pasted link whose address ends in parentheses, like many Wikipedia pages, lost its closing ")" when a period or a closing parenthesis came right after it, so the link opened the wrong page and its preview failed. Now the link keeps its own parenthesis and only the punctuation of the sentence stays outside.',
      es: 'Un link pegado cuya dirección termina en paréntesis, como muchas páginas de Wikipedia, perdía su ")" final cuando justo después venía un punto o un paréntesis de cierre, así que abría otra página y la vista previa fallaba. Ahora el link conserva su paréntesis y solo la puntuación de la oración queda afuera.',
      pt: 'Um link colado cujo endereço termina em parênteses, como muitas páginas da Wikipedia, perdia o ")" final quando logo depois vinha um ponto ou um parêntese de fechamento, então abria outra página e a prévia falhava. Agora o link mantém o próprio parêntese e só a pontuação da frase fica de fora.',
    },
  ],
} satisfies ChangelogEntry;
