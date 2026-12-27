import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-18-crm-product-currency-prices',
  date: '2026-12-18',
  title: {
    en: 'CRM: product prices in other currencies',
    es: 'CRM: precios de productos en otras monedas',
    pt: 'CRM: preços de produtos em outras moedas',
  },
  items: [
    {
      product: 'crm',
      en: 'A product can have its own price in other currencies besides its main one, as in HubSpot: in the product window, Prices in other currencies takes a currency and an amount per row (up to 20). When you add the product to a deal in one of those currencies, the line item uses that price instead of converting the main one with the exchange rate, and the product picker on the deal already shows it. The catalog lists the other prices under the main one, the export has a column for them, and the API takes them as prices.',
      es: 'Un producto puede tener su propio precio en otras monedas además de la principal, como en HubSpot: en la ventana del producto, Precios en otras monedas recibe una moneda y un monto por fila (hasta 20). Cuando sumás el producto a un deal en una de esas monedas, el line item usa ese precio en vez de convertir el principal con el tipo de cambio, y el selector de productos del deal ya lo muestra. El catálogo lista los otros precios debajo del principal, el export tiene una columna para ellos y la API los recibe como prices.',
      pt: 'Um produto pode ter seu próprio preço em outras moedas além da principal, como no HubSpot: na janela do produto, Preços em outras moedas recebe uma moeda e um valor por linha (até 20). Quando você adiciona o produto a um negócio em uma dessas moedas, o line item usa esse preço em vez de converter o principal com a taxa de câmbio, e o seletor de produtos do negócio já o mostra. O catálogo lista os outros preços abaixo do principal, a exportação tem uma coluna para eles e a API os recebe como prices.',
    },
  ],
} satisfies ChangelogEntry;
