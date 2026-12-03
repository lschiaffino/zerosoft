import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1446-crm-lead-preview-actions',
  date: '2026-11-30',
  title: {
    en: 'CRM: convert or disqualify a lead from its preview',
    es: 'CRM: convertir o descalificar un lead desde su vista previa',
    pt: 'CRM: converter ou desqualificar um lead pela prévia',
  },
  items: [
    {
      product: 'crm',
      en: 'The lead side preview has the same buttons as the lead record: Convert to deal, Disqualify with a reason, Reopen, or View deal once it was converted.',
      es: 'La vista previa lateral del lead tiene los mismos botones que su ficha: Convertir en deal, Descalificar con un motivo, Reabrir, o Ver deal si ya se convirtió.',
      pt: 'A prévia lateral do lead tem os mesmos botões do registro: Converter em negócio, Desqualificar com um motivo, Reabrir, ou Ver negócio quando já foi convertido.',
    },
    {
      product: 'crm',
      en: 'Once a lead has its contact or company, its card in the preview and on the record no longer says there is nothing left to link.',
      es: 'Cuando un lead ya tiene su contacto o su empresa, su tarjeta en la vista previa y en la ficha ya no dice que no queda nada para vincular.',
      pt: 'Quando um lead já tem seu contato ou sua empresa, o cartão na prévia e no registro não diz mais que não há nada para vincular.',
    },
  ],
} satisfies ChangelogEntry;
