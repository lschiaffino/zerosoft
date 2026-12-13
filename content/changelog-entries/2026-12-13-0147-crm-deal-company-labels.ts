import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-0147-crm-deal-company-labels',
  date: '2026-12-13',
  title: {
    en: 'CRM: labels on deal to company links',
    es: 'CRM: labels en los vínculos de deal con empresa',
    pt: 'CRM: rótulos nos vínculos de negócio com empresa',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins can now create association labels for deals and companies in Settings › Data › Association labels, such as Reseller or End customer. Pick the label on the Companies card of a deal or on the Deals card of a company, or send it through the API. Deleting a label clears it from the links that used it. People only label links between records they can see.',
      es: 'Ahora los admins pueden crear labels de asociación para deals y empresas en Ajustes › Datos › Labels de asociación, como Revendedor o Cliente final. El label se elige en la tarjeta Empresas de un deal o en la tarjeta Deals de una empresa, o se manda por la API. Al borrar un label, se quita de los vínculos que lo usaban. Cada persona solo pone labels en vínculos entre registros que puede ver.',
      pt: 'Agora os admins podem criar rótulos de associação para negócios e empresas em Configurações › Dados › Rótulos de associação, como Revendedor ou Cliente final. O rótulo é escolhido no cartão Empresas de um negócio ou no cartão Negócios de uma empresa, ou enviado pela API. Ao excluir um rótulo, ele sai dos vínculos que o usavam. Cada pessoa só rotula vínculos entre registros que pode ver.',
    },
  ],
} satisfies ChangelogEntry;
