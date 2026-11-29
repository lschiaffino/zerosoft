import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0350-crm-timeline-search-changes',
  date: '2026-11-29',
  title: {
    en: 'CRM: timeline search finds property changes',
    es: 'CRM: la búsqueda del timeline encuentra los cambios de propiedades',
    pt: 'CRM: a busca do timeline encontra as mudanças de propriedades',
  },
  items: [
    {
      product: 'crm',
      en: 'Searching a record timeline now also matches property change lines by what they say (the property, the old and new values, and who made the change).',
      es: 'Buscar en el timeline de un registro ahora también encuentra las líneas de cambios de propiedades por lo que dicen (la propiedad, el valor de antes y el nuevo, y quién lo cambió).',
      pt: 'Buscar no timeline de um registro agora também encontra as linhas de mudanças de propriedades pelo que dizem (a propriedade, o valor anterior e o novo, e quem fez a mudança).',
    },
  ],
} satisfies ChangelogEntry;
