import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-1645-forms-pinned-choices',
  date: '2026-12-28',
  title: {
    en: 'Forms: keep "Other" last when options are shuffled',
    es: 'Forms: "Otro" queda al final aunque las opciones se mezclen',
    pt: 'Forms: "Outro" fica no final mesmo com as opções embaralhadas',
  },
  items: [
    {
      product: 'forms',
      en: 'When a question shows its options in random order, each option now has a Keep last checkbox. Options like "Other" or "I don\'t know" stay at the end for every respondent while the rest are shuffled. Exclusive options already stayed last and still do.',
      es: 'Cuando una pregunta muestra las opciones en orden aleatorio, cada opción tiene ahora la casilla Dejar al final. Opciones como "Otro" o "No sé" quedan últimas para todos mientras el resto se mezcla. Las exclusivas ya quedaban al final y siguen igual.',
      pt: 'Quando uma pergunta mostra as opções em ordem aleatória, cada opção agora tem a caixa Manter no final. Opções como "Outro" ou "Não sei" ficam por último para todos enquanto o resto é embaralhado. As exclusivas já ficavam no final e continuam assim.',
    },
    {
      product: 'forms',
      en: 'On a phone, the option editor puts points and checkboxes on a second line, so the option text is no longer cut off.',
      es: 'En el teléfono, el editor de opciones pasa los puntos y las casillas a una segunda línea, así el texto de la opción ya no queda cortado.',
      pt: 'No celular, o editor de opções passa os pontos e as caixas para uma segunda linha, e o texto da opção não fica mais cortado.',
    },
  ],
} satisfies ChangelogEntry;
