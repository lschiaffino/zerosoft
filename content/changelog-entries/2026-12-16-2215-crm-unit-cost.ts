import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-16-2215-crm-unit-cost',
  date: '2026-12-16',
  title: {
    en: 'CRM products: unit cost and margin on every deal',
    es: 'Productos del CRM: costo unitario y margen en cada deal',
    pt: 'Produtos do CRM: custo unitário e margem em cada negócio',
  },
  items: [
    {
      product: 'crm',
      en: 'Products take a unit cost, like in HubSpot, and the catalog shows the margin over the price. When you add the product to a deal, the line brings its cost converted to the deal currency, and you can change it or clear it on the line. Each line with a cost shows its margin (net after discount, before tax, minus quantity times cost), and the deal shows the margin of those lines, in red when it is negative. Lines without a cost stay out of the margin. The cost never goes to the quote your customer sees.',
      es: 'Los productos tienen costo unitario, como en HubSpot, y el catálogo muestra el margen sobre el precio. Al sumar el producto a un deal, la línea trae su costo convertido a la moneda del deal, y se puede cambiar o vaciar en la línea. Cada línea con costo muestra su margen (el neto después del descuento y antes del impuesto, menos la cantidad por el costo), y el deal muestra el margen de esas líneas, en rojo si es negativo. Las líneas sin costo quedan fuera del margen. El costo nunca va al quote que ve el cliente.',
      pt: 'Os produtos têm custo unitário, como no HubSpot, e o catálogo mostra a margem sobre o preço. Ao adicionar o produto a um negócio, o item traz seu custo convertido para a moeda do negócio, e dá para mudar ou limpar no item. Cada item com custo mostra sua margem (o líquido depois do desconto e antes do imposto, menos a quantidade vezes o custo), e o negócio mostra a margem desses itens, em vermelho quando é negativa. Itens sem custo ficam fora da margem. O custo nunca vai para a cotação que o cliente vê.',
    },
  ],
} satisfies ChangelogEntry;
