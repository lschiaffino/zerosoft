import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1330-board-mermaid-sandbox',
  date: '2026-11-29',
  title: {
    en: 'Board: Mermaid becomes shapes in an isolated frame',
    es: 'Board: el Mermaid se pasa a formas en un marco aislado',
    pt: 'Board: o Mermaid vira formas em um quadro isolado',
  },
  items: [
    {
      product: 'board',
      en: 'When you paste Mermaid onto a board, or turn text or Mermaid into a diagram, the conversion now runs in an isolated frame with no access to the web, like Mermaid diagrams in Track and Docs. You get the same shapes as before.',
      es: 'Cuando pegás Mermaid en una pizarra, o pasás un texto o un Mermaid a diagrama, la conversión ahora corre en un marco aislado y sin acceso a la web, como los diagramas Mermaid de Track y Docs. Las formas son las mismas de antes.',
      pt: 'Quando você cola Mermaid em um quadro, ou transforma um texto ou um Mermaid em diagrama, a conversão agora roda em um quadro isolado e sem acesso à web, como os diagramas Mermaid do Track e do Docs. As formas são as mesmas de antes.',
    },
  ],
} satisfies ChangelogEntry;
