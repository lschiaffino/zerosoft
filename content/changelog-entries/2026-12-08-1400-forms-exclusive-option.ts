import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-08-forms-exclusive-option',
  date: '2026-12-08',
  title: {
    en: 'Forms: an exclusive option for multiple choice, like "None of the above"',
    es: 'Forms: una opción exclusiva en las preguntas múltiples, como "Ninguna de las anteriores"',
    pt: 'Forms: uma opção exclusiva nas perguntas de múltipla escolha, como "Nenhuma das anteriores"',
  },
  items: [
    {
      product: 'forms',
      en: 'In a multiple choice question, each option has an Exclusive checkbox. When someone picks that option the others are cleared, and picking another one clears it, so "None of the above" cannot be sent together with an answer. The server refuses the combination too, and with random order on, exclusive options stay at the end of the list.',
      es: 'En una pregunta de opción múltiple, cada opción tiene una casilla Exclusiva. Al elegir esa opción se borran las demás, y al elegir otra se borra ella, así que "Ninguna de las anteriores" no se puede enviar junto con otra respuesta. El servidor también rechaza la combinación, y con el orden aleatorio las opciones exclusivas quedan al final de la lista.',
      pt: 'Numa pergunta de múltipla escolha, cada opção tem uma caixa Exclusiva. Ao escolher essa opção as outras são desmarcadas, e ao escolher outra ela é desmarcada, então "Nenhuma das anteriores" não pode ser enviada junto com outra resposta. O servidor também recusa a combinação, e com a ordem aleatória as opções exclusivas ficam no fim da lista.',
    },
  ],
} satisfies ChangelogEntry;
