import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-29-0817-flow-deal-priority-empty',
  date: '2026-11-29',
  title: {
    en: 'Flow: an empty priority no longer clears a deal’s priority',
    es: 'Flow: una prioridad vacía ya no borra la del deal',
    pt: 'Flow: uma prioridade vazia não apaga mais a do negócio',
  },
  items: [
    {
      product: 'flow',
      en: 'When an "CRM: update record" step sets a deal’s priority to an empty value, such as a variable with no value, the deal keeps the priority it had, and the step lists it as unchanged. Automations and syncs that send an empty priority also leave it as it was.',
      es: 'Cuando un paso "CRM: actualizar registro" pone vacía la prioridad de un deal (por ejemplo, una variable sin valor), el deal sigue con la que tenía y el paso la muestra como sin cambios. Las automatizaciones y las sincronizaciones que mandan una prioridad vacía también la dejan como estaba.',
      pt: 'Quando um passo "CRM: atualizar registro" deixa vazia a prioridade de um negócio (por exemplo, uma variável sem valor), o negócio continua com a que tinha e o passo a mostra como sem alterações. As automações e sincronizações que enviam uma prioridade vazia também a deixam como estava.',
    },
  ],
} satisfies ChangelogEntry;
