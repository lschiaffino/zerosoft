import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-1042-crm-deal-close-default',
  date: '2026-12-21',
  title: {
    en: 'CRM: new deals start with a close date',
    es: 'CRM: los deals nuevos arrancan con fecha de cierre',
    pt: 'CRM: negócios novos começam com data de fechamento',
  },
  items: [
    {
      product: 'crm',
      en: 'When you create a deal, the close date now starts on the last day of the current month, like in HubSpot, in quick create, the board column and the full form. If you pick a won or lost stage it starts on today instead. You can change it or clear it before saving. Deals created by the API, an import or an automation are not affected.',
      es: 'Al crear un deal, la fecha de cierre ahora arranca en el último día del mes, como en HubSpot, en el alta rápida, la columna del tablero y el formulario completo. Si elegís una etapa de ganado o perdido, arranca en hoy. Podés cambiarla o borrarla antes de guardar. Los deals creados por la API, un import o una automatización no cambian.',
      pt: 'Ao criar um negócio, a data de fechamento agora começa no último dia do mês, como no HubSpot, na criação rápida, na coluna do quadro e no formulário completo. Se você escolher uma etapa de ganho ou perda, ela começa em hoje. Dá para mudar ou apagar antes de salvar. Negócios criados pela API, por uma importação ou por uma automação não mudam.',
    },
  ],
} satisfies ChangelogEntry;
