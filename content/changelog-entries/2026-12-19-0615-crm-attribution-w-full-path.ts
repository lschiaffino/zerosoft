import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-0615-crm-attribution-w-full-path',
  date: '2026-12-19',
  title: {
    en: 'CRM: W-shaped and full path attribution',
    es: 'CRM: atribución en W y de recorrido completo',
    pt: 'CRM: atribuição em W e de caminho completo',
  },
  items: [
    {
      product: 'crm',
      en: 'Attribution reports add two HubSpot models. W-shaped, in the deal and revenue reports, gives 30% to the first touchpoint, 30% to the last one before the contact was created and 30% to the last one before the deal was created, and splits 10% across the rest. Full path, in the revenue report, also counts the last touchpoint before the deal was won and gives 22.5% to each of the four. Both show in the model picker and in the comparison table next to the other models.',
      es: 'Los reportes de atribución suman dos modelos de HubSpot. En W, en los reportes de deals y de revenue, da 30% al primer punto de contacto, 30% al último antes de crearse el contacto y 30% al último antes de crearse el deal, y reparte 10% entre el resto. Recorrido completo, en el de revenue, cuenta también el último punto de contacto antes de ganarse el deal y da 22,5% a cada uno de los cuatro. Los dos aparecen en el selector de modelo y en la tabla comparativa junto a los demás.',
      pt: 'Os relatórios de atribuição ganham dois modelos do HubSpot. Em W, nos relatórios de negócios e de receita, dá 30% ao primeiro ponto de contato, 30% ao último antes de o contato ser criado e 30% ao último antes de o negócio ser criado, e divide 10% entre o resto. Caminho completo, no de receita, conta também o último ponto de contato antes de o negócio ser ganho e dá 22,5% a cada um dos quatro. Os dois aparecem no seletor de modelo e na tabela comparativa junto aos demais.',
    },
  ],
} satisfies ChangelogEntry;
