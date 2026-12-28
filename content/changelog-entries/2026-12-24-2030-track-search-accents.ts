import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-24-2030-track-search-accents',
  date: '2026-12-24',
  title: {
    en: 'Track: search ignores accents',
    es: 'Track: la búsqueda no distingue acentos',
    pt: 'Track: a busca não diferencia acentos',
  },
  items: [
    {
      product: 'track',
      en: 'Searching in Track no longer depends on accents or capitals: "migracion" finds "Migración", and "ano" finds "año". It works in Track › Search and in the search box of every list, across titles, descriptions and comments, and the matching text is still marked as it was written.',
      es: 'Buscar en Track ya no depende de los acentos ni de las mayúsculas: "migracion" encuentra "Migración", y "ano" encuentra "año". Funciona en Track › Buscar y en la búsqueda de cada lista, en títulos, descripciones y comentarios, y el texto que coincide se sigue marcando como está escrito.',
      pt: 'Buscar no Track não depende mais de acentos nem de maiúsculas: "migracao" encontra "Migração", e "aviao" encontra "avião". Funciona em Track › Buscar e na busca de cada lista, em títulos, descrições e comentários, e o texto que corresponde continua marcado como foi escrito.',
    },
  ],
} satisfies ChangelogEntry;
