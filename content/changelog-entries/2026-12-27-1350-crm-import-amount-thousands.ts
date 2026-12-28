import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-27-crm-import-amount-thousands',
  date: '2026-12-27',
  title: {
    en: 'CRM: "1.500" in a peso or real import is one thousand five hundred',
    es: 'CRM: "1.500" en un import en pesos o reales es mil quinientos',
    pt: 'CRM: "1.500" numa importação em pesos ou reais é mil e quinhentos',
  },
  items: [
    {
      product: 'crm',
      en: 'When you import a CSV, amounts in currencies written with a dot for thousands (pesos, reais, euros and others in the region) now read "1.500" as 1,500. Before, a deal could come in at 1.50. This uses the row currency, or the CRM base currency when the row has none, for deal amounts, currency fields and annual revenue. Amounts in dollars and plain number fields read the same as before.',
      es: 'Al importar un CSV, los montos en monedas que se escriben con punto de miles (pesos, reales, euros y otras de la región) ahora leen "1.500" como mil quinientos. Antes un deal podía entrar en 1,50. Se usa la moneda de la fila, o la moneda base del CRM si la fila no tiene, para el monto de los deals, los campos de moneda y la facturación anual. Los montos en dólares y los campos de número se leen igual que antes.',
      pt: 'Ao importar um CSV, os valores em moedas escritas com ponto de milhar (pesos, reais, euros e outras da região) agora leem "1.500" como mil e quinhentos. Antes um negócio podia entrar como 1,50. Vale a moeda da linha, ou a moeda base do CRM quando a linha não tem, para o valor dos negócios, os campos de moeda e o faturamento anual. Valores em dólares e campos de número são lidos como antes.',
    },
  ],
} satisfies ChangelogEntry;
