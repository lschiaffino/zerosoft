import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1500-crm-assoc-multi-labels',
  date: '2026-12-23',
  title: {
    en: 'CRM: several labels on one association',
    es: 'CRM: varias etiquetas en una misma asociación',
    pt: 'CRM: vários rótulos na mesma associação',
  },
  items: [
    {
      product: 'crm',
      en: 'A contact can now be both the decision maker and the billing contact of the same company. On the association cards of a contact, company or deal, the label button opens a list of checkboxes, and you can pick up to 10 labels per link. The API takes them as a labels list.',
      es: 'Un contacto ahora puede ser a la vez el decisor y el contacto de facturación de la misma empresa. En las tarjetas de asociaciones de un contacto, una empresa o un deal, el botón de etiqueta abre una lista de casillas, y podés elegir hasta 10 etiquetas por vínculo. La API las recibe como una lista labels.',
      pt: 'Um contato agora pode ser ao mesmo tempo o decisor e o contato de cobrança da mesma empresa. Nos cartões de associações de um contato, uma empresa ou um negócio, o botão de rótulo abre uma lista de caixas de seleção, e você pode escolher até 10 rótulos por vínculo. A API os recebe como uma lista labels.',
    },
  ],
} satisfies ChangelogEntry;
