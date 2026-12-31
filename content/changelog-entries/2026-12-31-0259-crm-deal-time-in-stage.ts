import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-crm-deal-time-in-stage',
  date: '2026-12-31',
  title: {
    en: 'CRM: see how long each deal has been in its stage',
    es: 'CRM: mirá hace cuánto está cada deal en su etapa',
    pt: 'CRM: veja há quanto tempo cada negócio está na etapa',
  },
  items: [
    {
      product: 'crm',
      en: 'Deals have a new Time in stage property. Add it to the board cards from Edit cards, or to the deals table from Edit columns, and each open deal shows the days since it entered its current stage, counting while it is still there. A deal that moved today says Today. Won and lost deals show nothing. It helps you spot deals that stopped moving even when there is still activity on them.',
      es: 'Los deals tienen una propiedad nueva, Tiempo en la etapa. Sumala a las tarjetas del board desde Editar tarjetas, o a la tabla de deals desde Editar columnas, y cada deal abierto muestra los días desde que entró a su etapa actual, contando mientras sigue ahí. Un deal que se movió hoy dice Hoy. Los ganados y perdidos no muestran nada. Te sirve para ver los deals que dejaron de avanzar aunque todavía tengan actividad.',
      pt: 'Os negócios têm uma propriedade nova, Tempo na etapa. Adicione aos cartões do board em Editar cartões, ou à tabela de negócios em Editar colunas, e cada negócio aberto mostra os dias desde que entrou na etapa atual, contando enquanto continua nela. Um negócio que mudou hoje diz Hoje. Ganhos e perdidos não mostram nada. Ajuda a ver os negócios que pararam de avançar mesmo quando ainda têm atividade.',
    },
  ],
} satisfies ChangelogEntry;
