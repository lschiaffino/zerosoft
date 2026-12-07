import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-06-2330-track-linear-sync-links',
  date: '2026-12-06',
  title: {
    en: 'Track: any link on an issue, and links sync both ways with Linear',
    es: 'Track: cualquier link en un issue, y los links se sincronizan en los dos sentidos con Linear',
    pt: 'Track: qualquer link num issue, e os links sincronizam nos dois sentidos com o Linear',
  },
  items: [
    {
      product: 'track',
      en: 'The Links section of an issue now takes any web address, like Links in Linear. Sentry, Zendesk, Intercom and Figma links are still recognized and keep their preview and ticket sync.',
      es: 'La sección Vínculos de un issue ahora acepta cualquier dirección web, como Links en Linear. Los links de Sentry, Zendesk, Intercom y Figma se siguen reconociendo y mantienen su vista previa y la sincronización con el ticket.',
      pt: 'A seção Vínculos de um issue agora aceita qualquer endereço web, como Links no Linear. Os links do Sentry, Zendesk, Intercom e Figma continuam sendo reconhecidos e mantêm a prévia e a sincronização com o ticket.',
    },
    {
      product: 'track',
      en: 'With the Linear sync on, a link added to an issue in Track shows up on the issue in Linear, and removing it removes it there, including links that came with the import. A link removed in Linear is removed in Track as soon as Linear sends its webhook. Links changed while the sync is paused go out when you resume, and the sync log shows each one.',
      es: 'Con la sincronización con Linear prendida, un link que se agrega a un issue en Track aparece en el issue de Linear, y quitarlo lo quita allá, también los que vinieron con el import. Un link que se quita en Linear se quita en Track apenas Linear manda su webhook. Los links que cambian con la sincronización en pausa salen al reanudar, y el registro de la sincronización muestra cada uno.',
      pt: 'Com a sincronização com o Linear ligada, um link adicionado a um issue no Track aparece no issue do Linear, e removê-lo o remove lá, inclusive os que vieram com a importação. Um link removido no Linear é removido no Track assim que o Linear manda o webhook. Os links alterados com a sincronização em pausa saem ao retomar, e o registro da sincronização mostra cada um.',
    },
  ],
} satisfies ChangelogEntry;
