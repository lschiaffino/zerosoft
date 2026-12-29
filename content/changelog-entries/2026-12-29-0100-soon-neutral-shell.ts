import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-29-0100-soon-neutral-shell',
  date: '2026-12-29',
  title: {
    en: 'Coming-soon apps no longer show the Link menu',
    es: 'Las apps que llegan pronto ya no muestran el menú de Link',
    pt: 'Os apps que chegam em breve não mostram mais o menu do Link',
  },
  items: [
    {
      product: 'platform',
      en: 'The page of an app that is not available yet, like Browser, used to show "Link" at the top and the Link menu on the side. It now shows the same neutral bar and menu as Home and Settings.',
      es: 'La página de una app que todavía no está disponible, como Browser, mostraba "Link" arriba y el menú de Link al costado. Ahora muestra la misma barra y el mismo menú neutros que Inicio y Ajustes.',
      pt: 'A página de um app que ainda não está disponível, como o Browser, mostrava "Link" no topo e o menu do Link ao lado. Agora mostra a mesma barra e o mesmo menu neutros do Início e dos Ajustes.',
    },
  ],
} satisfies ChangelogEntry;
