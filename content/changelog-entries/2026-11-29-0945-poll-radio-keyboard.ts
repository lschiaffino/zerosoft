import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0945-poll-radio-keyboard',
  date: '2026-11-29',
  title: {
    en: 'Lines and Inbox: single-answer polls work like radio buttons from the keyboard',
    es: 'Lines e Inbox: las encuestas de una respuesta se usan como botones de opción desde el teclado',
    pt: 'Lines e Inbox: enquetes de uma resposta funcionam como botões de opção pelo teclado',
  },
  items: [
    {
      product: 'groups',
      en: 'In a WhatsApp poll with one answer, Tab lands on your choice (or the first option) and the next Tab leaves the poll. The arrow keys, Home and End move between options without voting. Space or Enter votes for the focused option, and Delete removes your vote.',
      es: 'En una encuesta de WhatsApp de una respuesta, Tab cae en tu elección (o en la primera opción) y el siguiente Tab sale de la encuesta. Con las flechas, Inicio y Fin pasás de una opción a otra sin votar. Espacio o Enter votan la opción con el foco, y Suprimir saca tu voto.',
      pt: 'Em uma enquete do WhatsApp com uma resposta, Tab cai na sua escolha (ou na primeira opção) e o próximo Tab sai da enquete. Com as setas, Home e End você passa de uma opção para outra sem votar. Espaço ou Enter votam na opção em foco, e Delete tira o seu voto.',
    },
    {
      product: 'inbox',
      en: 'The same in Inbox.',
      es: 'Lo mismo en Inbox.',
      pt: 'O mesmo no Inbox.',
    },
  ],
} satisfies ChangelogEntry;
