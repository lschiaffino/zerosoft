import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-26-1128-docs-emoji-skin-tone',
  date: '2026-12-26',
  title: {
    en: 'Docs: choose a skin tone for emoji',
    es: 'Docs: elegí el tono de piel de los emojis',
    pt: 'Docs: escolha o tom de pele dos emojis',
  },
  items: [
    {
      product: 'docs',
      en: 'The icon picker has a skin tone button next to the search. Pick one of six tones and every hand and person in the picker uses it, and so do :name suggestions and :name: in the text. The choice is remembered in this browser.',
      es: 'El selector de íconos tiene un botón de tono de piel al lado de la búsqueda. Elegí uno de los seis tonos y todas las manos y personas del selector lo usan, igual que las sugerencias de :nombre y :nombre: en el texto. La elección queda guardada en este navegador.',
      pt: 'O seletor de ícones tem um botão de tom de pele ao lado da busca. Escolha um dos seis tons e todas as mãos e pessoas do seletor passam a usá-lo, assim como as sugestões de :nome e :nome: no texto. A escolha fica salva neste navegador.',
    },
  ],
} satisfies ChangelogEntry;
