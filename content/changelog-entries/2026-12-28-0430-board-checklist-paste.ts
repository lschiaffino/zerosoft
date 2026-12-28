import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-28-0430-board-checklist-paste',
  date: '2026-12-28',
  title: {
    en: 'Board: pasted checklists become clean stickies',
    es: 'Board: las checklists pegadas quedan como stickies limpios',
    pt: 'Board: checklists colados viram stickies limpos',
  },
  items: [
    {
      product: 'board',
      en: 'In Paste a list, a Markdown checklist ("- [ ] Task", "* [x] Done", "1. [ ] Step") no longer leaves "[ ]" at the start of each sticky: the bullet and the checkbox both go away. Lines that start with "+ " count as bullets too.',
      es: 'En Pegar una lista, una checklist de Markdown ("- [ ] Tarea", "* [x] Hecho", "1. [ ] Paso") ya no deja "[ ]" al principio de cada sticky: se van la viñeta y la casilla. Las líneas que empiezan con "+ " también cuentan como viñeta.',
      pt: 'Em Colar uma lista, um checklist em Markdown ("- [ ] Tarefa", "* [x] Feito", "1. [ ] Passo") não deixa mais "[ ]" no começo de cada sticky: o marcador e a caixa de seleção somem. Linhas que começam com "+ " também contam como marcador.',
    },
  ],
} satisfies ChangelogEntry;
