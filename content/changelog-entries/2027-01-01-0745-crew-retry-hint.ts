import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-0745-crew-retry-hint',
  date: '2027-01-01',
  title: {
    en: 'Crew: the failure card says what Try again does',
    es: 'Crew: la tarjeta de error dice qué hace Volver a intentar',
    pt: 'Crew: o cartão de erro diz o que Tentar de novo faz',
  },
  items: [
    {
      product: 'crew',
      en: 'When a task fails, the card now says under its buttons that Try again runs the same round again on the same branch, from the changes earlier rounds left, and counts as a follow-up. Before, that only showed up when you hovered the button with a mouse, so it never appeared on a phone.',
      es: 'Cuando una tarea falla, la tarjeta ahora dice debajo de sus botones que Volver a intentar corre la misma ronda de nuevo en la misma rama, desde los cambios que dejaron las rondas anteriores, y que cuenta como un seguimiento. Antes eso solo aparecía al pasar el mouse por el botón, así que en el teléfono no se veía nunca.',
      pt: 'Quando uma tarefa falha, o cartão agora diz embaixo dos botões que Tentar de novo roda a mesma rodada outra vez no mesmo branch, a partir das alterações que as rodadas anteriores deixaram, e conta como uma continuação. Antes isso só aparecia ao passar o mouse pelo botão, então no celular nunca aparecia.',
    },
  ],
} satisfies ChangelogEntry;
