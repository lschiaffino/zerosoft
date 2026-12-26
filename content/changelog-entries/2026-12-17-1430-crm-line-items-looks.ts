import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1430-crm-line-items-looks',
  date: '2026-12-17',
  title: {
    en: 'CRM: cleaner line items and product catalog',
    es: 'CRM: line items y catálogo de productos más prolijos',
    pt: 'CRM: itens de linha e catálogo de produtos mais limpos',
  },
  items: [
    {
      product: 'crm',
      en: 'On the deal page, a long product name in the line items ends in "…" instead of being cut at the edge (the full name shows when you click it), and the lines above the total and the margin run unbroken. In the Liquid look, tables no longer show a band of a different color on each side.',
      es: 'En la ficha del deal, un nombre de producto largo en los line items termina en "…" en vez de cortarse en el borde (el nombre entero se ve al hacer clic) y las líneas sobre el total y el margen van de punta a punta. En el aspecto Líquido, las tablas ya no muestran una franja de otro color en cada costado.',
      pt: 'Na página do negócio, um nome de produto longo nos itens de linha termina em "…" em vez de ser cortado na borda (o nome inteiro aparece ao clicar) e as linhas acima do total e da margem vão de ponta a ponta. No visual Líquido, as tabelas não mostram mais uma faixa de outra cor em cada lado.',
    },
  ],
} satisfies ChangelogEntry;
