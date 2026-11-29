import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-1215-mermaid-channel',
  date: '2026-11-29',
  title: {
    en: 'Track and Docs: diagrams stay between the page and its drawing frame',
    es: 'Track y Docs: los diagramas quedan entre la página y su marco de dibujo',
    pt: 'Track e Docs: os diagramas ficam entre a página e seu quadro de desenho',
  },
  items: [
    {
      product: 'track',
      en: 'Mermaid diagrams are still drawn in an isolated frame, which now exchanges diagrams only with the page that opened it, over a channel of its own. Nothing changes in how they look.',
      es: 'Los diagramas Mermaid se siguen dibujando en un marco aislado, que ahora intercambia los diagramas solo con la página que lo abrió, por un canal propio. No cambia cómo se ven.',
      pt: 'Os diagramas Mermaid continuam sendo desenhados em um quadro isolado, que agora troca os diagramas só com a página que o abriu, por um canal próprio. Nada muda na aparência.',
    },
  ],
} satisfies ChangelogEntry;
