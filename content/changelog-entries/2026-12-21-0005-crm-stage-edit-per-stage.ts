import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-21-0005-crm-stage-edit-per-stage',
  date: '2026-12-21',
  title: {
    en: 'CRM: a different list of who edits for each stage',
    es: 'CRM: una lista distinta de quién edita para cada etapa',
    pt: 'CRM: uma lista diferente de quem edita para cada etapa',
  },
  items: [
    {
      product: 'crm',
      en: 'In CRM › Settings › Sales › Pipeline rules, when "Limit who edits deals in these stages" covers two or more stages, any of them can have its own list of people and sales teams, like in HubSpot, where this is set stage by stage. The other stages keep the shared list. It works the same for the lead pipeline, on the board, the record page, bulk edits and the API.',
      es: 'En CRM › Ajustes › Ventas › Reglas de pipeline, cuando "Limitar quién edita deals en estas etapas" abarca dos etapas o más, cualquiera puede tener su propia lista de personas y equipos de venta, como en HubSpot, donde se elige etapa por etapa. Las demás etapas siguen con la lista común. Funciona igual en el pipeline de leads, en el tablero, la ficha, la edición en masa y la API.',
      pt: 'Em CRM › Configurações › Vendas › Regras de pipeline, quando "Limitar quem edita deals nestas etapas" abrange duas etapas ou mais, qualquer uma pode ter sua própria lista de pessoas e equipes de vendas, como no HubSpot, onde isso é definido etapa por etapa. As outras etapas continuam com a lista comum. Funciona igual no pipeline de leads, no quadro, na página do registro, na edição em massa e na API.',
    },
  ],
} satisfies ChangelogEntry;
