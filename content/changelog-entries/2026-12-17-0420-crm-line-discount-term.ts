import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-0420-crm-line-discount-term',
  date: '2026-12-17',
  title: {
    en: 'CRM line items: fixed discounts and term length',
    es: 'Líneas del CRM: descuentos de monto fijo y plazo',
    pt: 'Itens do CRM: descontos de valor fixo e prazo',
  },
  items: [
    {
      product: 'crm',
      en: 'A deal line item takes its discount as a percentage or as a fixed amount per unit, like the unit discount in HubSpot: pick the type next to the number. Recurring lines take a term in months, and the line total covers every billing period in the term (12 months of a monthly plan is 12 charges), so the deal amount, the margin and the quote follow it. The quote shows the fixed discount and the term, and the line items also fit the middle column of the deal page and the phone: each line becomes a card with its labels.',
      es: 'Una línea del deal lleva el descuento como porcentaje o como monto fijo por unidad, como el descuento unitario de HubSpot: el tipo se elige al lado del número. Las líneas recurrentes tienen un plazo en meses, y el total de la línea cubre todos los cobros del plazo (12 meses de un plan mensual son 12 cobros), así que el monto del deal, el margen y el quote lo siguen. El quote muestra el descuento fijo y el plazo, y las líneas entran en la columna del medio de la ficha del deal y en el teléfono: cada línea pasa a una tarjeta con sus rótulos.',
      pt: 'Um item do negócio leva o desconto como percentual ou como valor fixo por unidade, como o desconto unitário do HubSpot: o tipo se escolhe ao lado do número. Itens recorrentes têm um prazo em meses, e o total do item cobre todas as cobranças do prazo (12 meses de um plano mensal são 12 cobranças), então o valor do negócio, a margem e a cotação acompanham. A cotação mostra o desconto fixo e o prazo, e os itens cabem na coluna do meio da página do negócio e no celular: cada item vira um cartão com seus rótulos.',
    },
  ],
} satisfies ChangelogEntry;
