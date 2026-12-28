import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-1720-cmdk-title-first',
  date: '2026-12-27',
  title: {
    en: 'Search: result names are no longer cut off by long details',
    es: 'Búsqueda: los nombres de los resultados ya no se cortan por un detalle largo',
    pt: 'Busca: os nomes dos resultados não são mais cortados por um detalhe longo',
  },
  items: [
    {
      product: 'platform',
      en: 'In ⌘K, a result with a long detail next to it (a link with a long destination, a settings path) showed its name as "Newsl…". The name now keeps its full width, and the detail on the right is what gets shortened.',
      es: 'En ⌘K, un resultado con un detalle largo al lado (un link con un destino largo, la ruta de un ajuste) mostraba el nombre como "Newsl…". Ahora el nombre ocupa su ancho completo y lo que se acorta es el detalle de la derecha.',
      pt: 'No ⌘K, um resultado com um detalhe longo ao lado (um link com um destino longo, o caminho de uma configuração) mostrava o nome como "Newsl…". Agora o nome ocupa a largura toda e o que é encurtado é o detalhe da direita.',
    },
  ],
} satisfies ChangelogEntry;
