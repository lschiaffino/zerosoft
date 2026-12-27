import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-2100-docs-all-emoji',
  date: '2026-12-25',
  title: {
    en: 'Docs: every emoji, in the icon picker and by name',
    es: 'Docs: todos los emojis, en el selector de íconos y por nombre',
    pt: 'Docs: todos os emojis, no seletor de ícones e pelo nome',
  },
  items: [
    {
      product: 'docs',
      en: 'The icon picker now has all the standard emoji in nine groups, including people, travel, activities and flags, with a row of shortcuts to jump to each group. Search finds them by name in English, Spanish or Portuguese.',
      es: 'El selector de íconos ahora tiene todos los emojis estándar en nueve grupos, con personas, viajes, actividades y banderas, y una fila de atajos para ir a cada grupo. La búsqueda los encuentra por nombre en español, inglés o portugués.',
      pt: 'O seletor de ícones agora tem todos os emojis padrão em nove grupos, com pessoas, viagens, atividades e bandeiras, e uma fila de atalhos para ir a cada grupo. A busca os encontra pelo nome em português, espanhol ou inglês.',
    },
    {
      product: 'docs',
      en: 'Typing :name in a page lists any of them too, so :giraffe or :flag_ar: work like :fire did.',
      es: 'Escribir :nombre en una página también lista cualquiera, así que :jirafa o :flag_ar: andan como ya andaba :fuego.',
      pt: 'Digitar :nome em uma página também lista qualquer um, então :girafa ou :flag_ar: funcionam como :fogo já funcionava.',
    },
  ],
} satisfies ChangelogEntry;
