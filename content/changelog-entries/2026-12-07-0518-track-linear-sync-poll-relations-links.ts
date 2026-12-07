import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-0518-track-linear-sync-poll-relations-links',
  date: '2026-12-07',
  title: {
    en: 'Track: the Linear sync catches relations and removed links without webhooks',
    es: 'Track: la sincronización con Linear trae relaciones y links quitados sin webhooks',
    pt: 'Track: a sincronização com o Linear traz relações e links removidos sem webhooks',
  },
  items: [
    {
      product: 'track',
      en: 'The check the Linear sync runs every 5 minutes now also brings relations created in Linear, and removes in Track the relations and links that were removed in Linear. Before, those only arrived through a Linear webhook, so a connection whose webhook could not be created, or a lost webhook, missed them. Before removing anything, Track reads it again from Linear, and a relation or link that just went out from Track is left alone.',
      es: 'El chequeo que la sincronización con Linear hace cada 5 minutos ahora también trae las relaciones creadas en Linear y quita en Track las relaciones y los links que se quitaron en Linear. Antes eso solo llegaba por un webhook de Linear, así que una conexión sin webhook, o un webhook perdido, se lo salteaba. Antes de quitar algo, Track lo vuelve a leer de Linear, y una relación o un link que recién salió de Track no se toca.',
      pt: 'A verificação que a sincronização com o Linear faz a cada 5 minutos agora também traz as relações criadas no Linear e remove no Track as relações e os links que foram removidos no Linear. Antes isso só chegava por um webhook do Linear, então uma conexão sem webhook, ou um webhook perdido, ficava sem eles. Antes de remover algo, o Track lê de novo no Linear, e uma relação ou um link que acabou de sair do Track não é tocado.',
    },
  ],
} satisfies ChangelogEntry;
