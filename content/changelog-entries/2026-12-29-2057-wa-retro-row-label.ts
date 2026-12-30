import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-2057-wa-retro-row-label',
  date: '2026-12-29',
  title: {
    en: 'Lines and Inbox: in the Retro look, the labels of the open chat can be read',
    es: 'Lines e Inbox: en el aspecto Retro, las etiquetas del chat abierto se leen',
    pt: 'Lines e Inbox: no visual Retrô, as etiquetas da conversa aberta podem ser lidas',
  },
  items: [
    {
      product: 'groups',
      en: 'In the Retro look the open chat in the list is a blue selection with white text, but its labels stayed dark gray and could not be read (teal in dark mode). They are now white like the rest of the row, and the color square of each label has a white edge so a purple or blue label stands out from the selection.',
      es: 'En el aspecto Retro, el chat abierto en la lista es una selección azul con texto blanco, pero sus etiquetas seguían en gris oscuro y no se leían (sobre verde azulado en el modo oscuro). Ahora van en blanco como el resto de la fila, y el cuadradito de color de cada etiqueta tiene un borde blanco para que una violeta o azul no se pierda contra la selección.',
      pt: 'No visual Retrô, a conversa aberta na lista é uma seleção azul com texto branco, mas as etiquetas continuavam em cinza-escuro e não dava para ler (sobre verde-azulado no modo escuro). Agora ficam em branco como o resto da linha, e o quadradinho de cor de cada etiqueta tem uma borda branca para que uma roxa ou azul não se perca na seleção.',
    },
    {
      product: 'inbox',
      en: 'In the Retro look, the color dot of a folder on the open chat has a white edge, so it stands out from the blue selection.',
      es: 'En el aspecto Retro, el punto de color de una carpeta en el chat abierto tiene un borde blanco, así se distingue de la selección azul.',
      pt: 'No visual Retrô, o ponto de cor de uma pasta na conversa aberta tem uma borda branca, para se destacar da seleção azul.',
    },
  ],
} satisfies ChangelogEntry;
