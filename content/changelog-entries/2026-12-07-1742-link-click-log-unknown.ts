import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-link-click-log-unknown',
  date: '2026-12-07',
  title: {
    en: 'Link: the click log says Unknown for data a click did not bring',
    es: 'Link: el registro de clics dice Desconocido para los datos que un clic no trajo',
    pt: 'Link: o registro de cliques diz Desconhecido para os dados que um clique não trouxe',
  },
  items: [
    {
      product: 'link',
      en: 'When a click came without a city, country, device, browser or operating system, the click log showed "None" in that cell, while the breakdowns above called the same clicks "Unknown". The log now uses the same label, and a click without a referrer shows as direct, as in the Referrers breakdown.',
      es: 'Cuando un clic llegaba sin ciudad, país, dispositivo, navegador o sistema operativo, el registro de clics mostraba "Ninguno" en esa celda, mientras los desgloses de arriba llamaban "Desconocido" a esos mismos clics. Ahora el registro usa la misma etiqueta, y un clic sin referrer se muestra como directo, como en el desglose de Referrers.',
      pt: 'Quando um clique chegava sem cidade, país, dispositivo, navegador ou sistema operacional, o registro de cliques mostrava "Nenhum" nessa célula, enquanto os detalhamentos acima chamavam esses mesmos cliques de "Desconhecido". Agora o registro usa o mesmo rótulo, e um clique sem referrer aparece como direto, como no detalhamento de Referrers.',
    },
  ],
} satisfies ChangelogEntry;
