import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-1805-track-linear-sync-relations',
  date: '2026-12-06',
  title: {
    en: 'Track: issue relations sync live with Linear',
    es: 'Track: las relaciones entre issues se sincronizan en vivo con Linear',
    pt: 'Track: as relações entre issues sincronizam ao vivo com o Linear',
  },
  items: [
    {
      product: 'track',
      en: 'With the Linear sync on, adding a relation between two issues in Track (blocks, related or duplicate) adds it in Linear, and removing it removes it there, including relations that came with the import. Relations added or removed in Linear show up in Track as soon as Linear sends its webhook (they are not part of the check every 5 minutes).',
      es: 'Con la sincronización con Linear prendida, agregar una relación entre dos issues en Track (bloquea, relacionado o duplicado) la agrega en Linear, y quitarla la quita allá, también las que vinieron con el import. Las relaciones que se agregan o quitan en Linear aparecen en Track apenas Linear manda su webhook (no entran en el chequeo de cada 5 minutos).',
      pt: 'Com a sincronização com o Linear ligada, adicionar uma relação entre dois issues no Track (bloqueia, relacionado ou duplicado) a adiciona no Linear, e removê-la a remove lá, inclusive as que vieram com a importação. As relações adicionadas ou removidas no Linear aparecem no Track assim que o Linear manda o webhook (não entram na verificação a cada 5 minutos).',
    },
    {
      product: 'track',
      en: 'Both issues have to be in synced teams. Relations changed while the sync is paused go out when you resume, and the sync log shows each one.',
      es: 'Los dos issues tienen que estar en teams sincronizados. Las relaciones que cambian con la sincronización en pausa salen al reanudar, y el registro de la sincronización muestra cada una.',
      pt: 'Os dois issues precisam estar em times sincronizados. As relações alteradas com a sincronização em pausa saem ao retomar, e o registro da sincronização mostra cada uma.',
    },
  ],
} satisfies ChangelogEntry;
