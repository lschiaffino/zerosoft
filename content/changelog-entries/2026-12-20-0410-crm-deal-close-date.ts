import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-20-crm-deal-close-date',
  date: '2026-12-20',
  title: {
    en: 'CRM: a deal closes on the day it is won or lost',
    es: 'CRM: un deal cierra el día que se gana o se pierde',
    pt: 'CRM: um negócio fecha no dia em que é ganho ou perdido',
  },
  items: [
    {
      product: 'crm',
      en: 'When a deal moves to a won or lost stage, its close date now changes to that day, as in HubSpot, so the close date column, reports by close date and the HubSpot sync show when it really closed instead of the date you expected. Reopening the deal keeps the date, and a close date typed while moving the deal is kept. Each pipeline can turn this off in CRM settings › Sales › Pipeline rules.',
      es: 'Cuando un deal pasa a una etapa de ganado o perdido, su fecha de cierre ahora cambia a ese día, como en HubSpot: la columna de fecha de cierre, los reportes por fecha de cierre y el sync con HubSpot muestran cuándo cerró de verdad y no la fecha que esperabas. Reabrir el deal conserva la fecha, y una fecha de cierre escrita al mover el deal se respeta. Cada pipeline lo puede apagar en Ajustes del CRM › Ventas › Reglas de pipeline.',
      pt: 'Quando um negócio vai para uma etapa de ganho ou perdido, a data de fechamento agora muda para esse dia, como no HubSpot: a coluna de data de fechamento, os relatórios por data de fechamento e a sincronização com o HubSpot mostram quando ele fechou de verdade, e não a data que você esperava. Reabrir o negócio mantém a data, e uma data de fechamento digitada ao mover o negócio é mantida. Cada pipeline pode desligar isso em Configurações do CRM › Vendas › Regras de pipeline.',
    },
    {
      product: 'crm',
      en: 'Fixed: a deal created directly in a won or lost stage kept counting as open pipeline and never showed as won. It is now closed from the start, on its close date if you gave one in the past, or today.',
      es: 'Arreglado: un deal creado directamente en una etapa de ganado o perdido seguía contando como pipeline abierto y nunca aparecía como ganado. Ahora nace cerrado, en su fecha de cierre si cargaste una pasada, o hoy.',
      pt: 'Corrigido: um negócio criado diretamente em uma etapa de ganho ou perdido continuava contando como pipeline aberto e nunca aparecia como ganho. Agora ele já nasce fechado, na data de fechamento se você informou uma data passada, ou hoje.',
    },
  ],
} satisfies ChangelogEntry;
