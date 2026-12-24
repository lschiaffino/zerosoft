import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-1230-link-bulk-untag',
  date: '2026-12-24',
  title: {
    en: 'Link: Remove a tag from many links at once',
    es: 'Link: quitar una etiqueta de varios links a la vez',
    pt: 'Link: remover uma etiqueta de vários links de uma vez',
  },
  items: [
    {
      product: 'link',
      en: 'Select links in the list, choose Tag and use Remove tag to take a tag off all of them. Links that did not have it stay as they are, and the change shows in each link activity log.',
      es: 'Seleccioná links en la lista, elegí Etiquetar y usá Quitar etiqueta para sacar una etiqueta de todos a la vez. Los links que no la tenían quedan igual, y el cambio aparece en el registro de actividad de cada link.',
      pt: 'Selecione links na lista, escolha Etiquetar e use Remover etiqueta para tirar uma etiqueta de todos de uma vez. Os links que não a tinham ficam como estão, e a mudança aparece no registro de atividade de cada link.',
    },
  ],
} satisfies ChangelogEntry;
