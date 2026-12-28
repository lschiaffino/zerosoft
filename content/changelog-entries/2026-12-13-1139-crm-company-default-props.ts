import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-13-1139-crm-company-default-props',
  date: '2026-12-13',
  title: {
    en: 'CRM: annual revenue, type, address and time zone on companies',
    es: 'CRM: facturación anual, tipo, dirección y zona horaria en empresas',
    pt: 'CRM: receita anual, tipo, endereço e fuso horário nas empresas',
  },
  items: [
    {
      product: 'crm',
      en: 'Companies now come with annual revenue, type (prospect, partner, reseller, vendor or other), street address, state or region, postal code and time zone, without creating them as custom properties. They show on the record, with a new Address card, in the preview and the create form, and work in filters, imports (HubSpot and Salesforce column names included), exports, merges, the Flow update record step, calculated properties and the property history. The two-way sync with HubSpot carries them both ways.',
      es: 'Las empresas ahora traen facturación anual, tipo (prospecto, socio, revendedor, proveedor u otro), dirección, provincia o estado, código postal y zona horaria, sin crearlas como propiedades propias. Se ven en la ficha, con una tarjeta Dirección nueva, en la vista previa y en el alta, y funcionan en filtros, importaciones (con los nombres de columna de HubSpot y Salesforce), exportaciones, fusiones, el paso de Flow que actualiza registros, propiedades calculadas y el historial de cambios. El sync de dos vías con HubSpot las lleva y las trae.',
      pt: 'As empresas agora vêm com receita anual, tipo (prospect, parceiro, revendedor, fornecedor ou outro), endereço, estado ou região, CEP e fuso horário, sem criá-los como propriedades próprias. Aparecem no registro, com um novo cartão Endereço, na prévia e no cadastro, e funcionam em filtros, importações (com os nomes de coluna do HubSpot e do Salesforce), exportações, mesclagens, a etapa do Flow que atualiza registros, propriedades calculadas e no histórico de alterações. A sincronização de duas vias com o HubSpot leva e traz esses campos.',
    },
  ],
} satisfies ChangelogEntry;
