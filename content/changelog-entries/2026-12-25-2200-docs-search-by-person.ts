import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2200-docs-search-by-person',
  date: '2026-12-25',
  title: {
    en: 'Docs: filter page search by person',
    es: 'Docs: filtrá la búsqueda de páginas por persona',
    pt: 'Docs: filtre a busca de páginas por pessoa',
  },
  items: [
    {
      product: 'docs',
      en: 'Page search (⌘P) has a new "By" filter in workspaces with more than one person. Pick someone to see only the pages they created or were the last to edit. Pages created before today match by their last editor. The filter only narrows what you can already open.',
      es: 'La búsqueda de páginas (⌘P) tiene un filtro nuevo, "De", en los workspaces con más de una persona. Elegí a alguien para ver solo las páginas que creó o que fue la última persona en editar. Las páginas creadas antes de hoy coinciden por quien las editó último. El filtro solo acota lo que ya podés abrir.',
      pt: 'A busca de páginas (⌘P) tem um filtro novo, "De", nos workspaces com mais de uma pessoa. Escolha alguém para ver só as páginas que essa pessoa criou ou foi a última a editar. As páginas criadas antes de hoje coincidem por quem editou por último. O filtro só restringe o que você já pode abrir.',
    },
  ],
} satisfies ChangelogEntry;
