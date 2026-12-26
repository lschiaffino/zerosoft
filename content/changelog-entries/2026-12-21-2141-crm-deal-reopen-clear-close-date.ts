import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-2141-crm-deal-reopen-clear-close-date',
  date: '2026-12-21',
  title: {
    en: 'CRM: clear the close date when a deal is reopened',
    es: 'CRM: borrar la fecha de cierre cuando se reabre un deal',
    pt: 'CRM: limpar a data de fechamento quando um negócio é reaberto',
  },
  items: [
    {
      product: 'crm',
      en: 'Each deal pipeline has a new option in Settings › Sales › Pipeline rules, like in HubSpot: clear the close date when a won or lost deal is reopened. It is off by default, so reopening keeps the date as before. When it is on, moving a deal from a won or lost stage back to an open stage empties its close date, and the change shows in the property history. A close date typed while moving the deal is kept.',
      es: 'Cada pipeline de deals tiene una opción nueva en Ajustes › Ventas › Reglas de pipeline, como en HubSpot: borrar la fecha de cierre cuando se reabre un deal ganado o perdido. Viene apagada, así que reabrir conserva la fecha como antes. Prendida, mover un deal de una etapa de ganado o perdido a una abierta deja su fecha de cierre vacía, y el cambio se ve en el historial de la propiedad. Una fecha de cierre escrita al mover el deal se respeta.',
      pt: 'Cada pipeline de negócios tem uma opção nova em Configurações › Vendas › Regras de pipeline, como no HubSpot: limpar a data de fechamento quando um negócio ganho ou perdido é reaberto. Vem desligada, então reabrir mantém a data como antes. Ligada, mover um negócio de uma etapa de ganho ou perdido para uma aberta deixa a data de fechamento vazia, e a mudança aparece no histórico da propriedade. Uma data de fechamento digitada ao mover o negócio é mantida.',
    },
  ],
} satisfies ChangelogEntry;
