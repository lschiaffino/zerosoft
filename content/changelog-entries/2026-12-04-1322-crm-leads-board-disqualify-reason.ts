import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-04-1322-crm-leads-board-disqualify-reason',
  date: '2026-12-04',
  title: {
    en: 'CRM leads: moving a card to Disqualified asks for the reason',
    es: 'Leads del CRM: llevar una card a Descalificado pide el motivo',
    pt: 'Leads do CRM: levar um cartão para Desqualificado pede o motivo',
  },
  items: [
    {
      product: 'crm',
      en: 'On the leads board, dragging a card to a disqualified stage or picking it in Move to opens the same reason dialog as the Disqualify button. Cancel leaves the card where it was. Moving it back to an open stage clears the reason, like Reopen.',
      es: 'En el board de leads, arrastrar una card a una etapa de descalificado o elegirla en Mover a abre el mismo diálogo del motivo que el botón Descalificar. Cancelar deja la card donde estaba. Volverla a una etapa abierta borra el motivo, como Reabrir.',
      pt: 'No quadro de leads, arrastar um cartão para uma etapa de desqualificado ou escolhê-la em Mover para abre o mesmo diálogo do motivo que o botão Desqualificar. Cancelar deixa o cartão onde estava. Voltar para uma etapa aberta apaga o motivo, como Reabrir.',
    },
  ],
} satisfies ChangelogEntry;
