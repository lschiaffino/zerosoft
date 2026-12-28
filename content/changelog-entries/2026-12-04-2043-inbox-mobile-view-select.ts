import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-2043-inbox-mobile-view-select',
  date: '2026-12-04',
  title: {
    en: 'Lines and Inbox: the chat search box shows in Liquid light, and the phone view list matches it',
    es: 'Lines e Inbox: el buscador de chats se ve en Líquido claro, y la lista de vistas del teléfono combina con él',
    pt: 'Lines e Inbox: a busca de conversas aparece no Líquido claro, e a lista de visualizações do celular combina com ela',
  },
  items: [
    {
      product: 'groups',
      en: 'With the Liquid look in light mode, the search box above the chat list was white glass with no border on a white panel, so the field could not be seen. It now has the gray of the search box, like in the other looks.',
      es: 'Con el aspecto Líquido en claro, el buscador arriba de la lista de chats era vidrio blanco sin borde sobre un panel blanco: no se veía el campo. Ahora tiene el gris del buscador, como en los demás aspectos.',
      pt: 'Com a aparência Líquido no modo claro, a busca acima da lista de conversas era vidro branco sem borda sobre um painel branco: o campo não aparecia. Agora tem o cinza da busca, como nas outras aparências.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox. And on a phone, the list that replaces the tabs (Inbox, To reply, Archived…) sits right under the search box but had the generic field look, a black box with a border in dark mode. It now has the same face as the search box in every look, light and dark (sunken in Retro).',
      es: 'Lo mismo en Inbox. Y en el teléfono, la lista que reemplaza a las pestañas (Inbox, Por responder, Archivados…) está justo debajo del buscador pero tenía la cara de los campos genéricos, una caja negra con borde en oscuro. Ahora tiene la misma cara que el buscador en todos los aspectos, claro y oscuro (hundida en Retro).',
      pt: 'O mesmo no Inbox. E no celular, a lista que substitui as abas (Inbox, Para responder, Arquivadas…) fica logo abaixo da busca, mas tinha a cara dos campos genéricos, uma caixa preta com borda no modo escuro. Agora tem a mesma cara da busca em todas as aparências, claro e escuro (afundada no Retrô).',
    },
  ],
} satisfies ChangelogEntry;
