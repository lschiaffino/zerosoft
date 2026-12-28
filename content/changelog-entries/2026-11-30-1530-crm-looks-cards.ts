import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-11-30-1530-crm-looks-cards',
  date: '2026-11-30',
  title: {
    en: 'CRM: the Sequences card matches the other record cards in the Classic and Liquid looks',
    es: 'CRM: la tarjeta de Secuencias se ve como las demás de la ficha en los aspectos Clásico y Líquido',
    pt: 'CRM: o cartão de Sequências fica igual aos outros do registro nos visuais Clássico e Líquido',
  },
  items: [
    {
      product: 'crm',
      en: 'In the Classic and Liquid looks, the Sequences card on a contact record no longer shows as a separate box among the other cards of the right column.',
      es: 'En los aspectos Clásico y Líquido, la tarjeta de Secuencias de la ficha de un contacto ya no aparece como una caja aparte entre las demás tarjetas de la columna derecha.',
      pt: 'Nos visuais Clássico e Líquido, o cartão de Sequências no registro de um contato não aparece mais como uma caixa separada entre os outros cartões da coluna direita.',
    },
  ],
} satisfies ChangelogEntry;
