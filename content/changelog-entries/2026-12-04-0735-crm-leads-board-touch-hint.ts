import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-0735-crm-leads-board-touch-hint',
  date: '2026-12-04',
  title: {
    en: 'CRM: the leads board explains how to move a card on a phone',
    es: 'CRM: el board de leads explica cómo mover una card en el teléfono',
    pt: 'CRM: o quadro de leads explica como mover um card no celular',
  },
  items: [
    {
      product: 'crm',
      en: 'On touch screens and narrow windows, the leads board no longer says to drag a card. It points to the Move to menu on each card, which is how you change the stage there.',
      es: 'En pantallas táctiles y ventanas angostas, el board de leads ya no dice que arrastres una card. Señala el menú Mover a de cada card, que es como se cambia la etapa ahí.',
      pt: 'Em telas de toque e janelas estreitas, o quadro de leads não diz mais para arrastar um card. Aponta para o menu Mover para de cada card, que é como se muda a etapa ali.',
    },
  ],
} satisfies ChangelogEntry;
