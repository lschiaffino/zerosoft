import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1010-wa-link-parens',
  date: '2026-12-27',
  title: {
    en: 'Lines and Inbox: links with parentheses open the right page',
    es: 'Lines e Inbox: los links con paréntesis abren la página correcta',
    pt: 'Lines e Inbox: links com parênteses abrem a página certa',
  },
  items: [
    {
      product: 'groups',
      en: 'A link that ends in its own parentheses, like many Wikipedia pages, was cut before the last ")" and opened the wrong page, and its preview showed the wrong page too. Now the link stays whole. A parenthesis around the link in the sentence still stays out.',
      es: 'Un link que termina con sus propios paréntesis, como muchas páginas de Wikipedia, se cortaba antes del último ")" y abría otra página, y la vista previa también mostraba otra. Ahora el link queda entero. Un paréntesis que envuelve el link en la oración sigue quedando afuera.',
      pt: 'Um link que termina com seus próprios parênteses, como muitas páginas da Wikipédia, era cortado antes do último ")" e abria outra página, e a prévia também mostrava outra. Agora o link fica inteiro. Um parêntese que envolve o link na frase continua de fora.',
    },
    {
      product: 'inbox',
      en: 'In WhatsApp chats, a link that ends in its own parentheses now opens the right page and shows the right preview.',
      es: 'En los chats de WhatsApp, un link que termina con sus propios paréntesis ahora abre la página correcta y muestra la vista previa correcta.',
      pt: 'Nas conversas do WhatsApp, um link que termina com seus próprios parênteses agora abre a página certa e mostra a prévia certa.',
    },
  ],
} satisfies ChangelogEntry;
