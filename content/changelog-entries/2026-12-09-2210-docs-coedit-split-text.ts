import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-09-docs-coedit-split-text',
  date: '2026-12-09',
  title: {
    en: 'Docs: text typed while someone splits the paragraph stays where it was written',
    es: 'Docs: lo que se escribe mientras otra persona parte el párrafo queda donde se escribió',
    pt: 'Docs: o que se escreve enquanto outra pessoa divide o parágrafo fica onde foi escrito',
  },
  items: [
    {
      product: 'docs',
      en: 'With simultaneous editing on, if someone pressed Enter in a paragraph while you were typing further along in it, your text could end up at the end of the first half. It now goes to the new paragraph, where you were typing.',
      es: 'Con la edición simultánea prendida, si alguien apretaba Enter en un párrafo mientras escribías más adelante en ese mismo párrafo, tu texto podía quedar al final de la primera mitad. Ahora va al párrafo nuevo, donde estabas escribiendo.',
      pt: 'Com a edição simultânea ligada, se alguém apertava Enter num parágrafo enquanto você escrevia mais adiante nesse mesmo parágrafo, seu texto podia ficar no fim da primeira metade. Agora vai para o parágrafo novo, onde você estava escrevendo.',
    },
  ],
} satisfies ChangelogEntry;
