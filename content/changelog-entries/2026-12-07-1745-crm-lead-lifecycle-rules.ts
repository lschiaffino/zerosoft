import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-crm-lead-lifecycle-rules',
  date: '2026-12-07',
  title: {
    en: 'CRM: pipeline rules for leads and the lifecycle stage',
    es: 'CRM: reglas de pipeline para leads y el ciclo de vida',
    pt: 'CRM: regras de pipeline para leads e o ciclo de vida',
  },
  items: [
    {
      product: 'crm',
      en: 'CRM Settings › Sales › Pipeline rules now covers the lead pipeline and the lifecycle stage too. Leads take the same four rules as deals: no skipping stages, no moving backwards, create only in chosen stages, and limit who edits leads in chosen stages (they can still see them). Qualified and disqualified are always reachable. Contacts and companies can be kept from skipping lifecycle stages or moving back from one they reached; clearing the lifecycle stage counts as moving back. Members follow the rules on the board, record pages, bulk edits, playbooks and call follow-up suggestions; owners, admins, workflows, the API, imports and the automatic lifecycle are not limited.',
      es: 'Ajustes del CRM › Ventas › Reglas de pipeline ahora cubre también el pipeline de leads y la etapa del ciclo de vida. Los leads tienen las mismas cuatro reglas que los deals: no saltear etapas, no volver atrás, crear solo en las etapas elegidas y limitar quién edita leads en las etapas elegidas (los demás los siguen viendo). Calificado y descalificado siempre se pueden. A contactos y empresas se les puede impedir saltear etapas del ciclo de vida o volver de una a la que llegaron; vaciar la etapa cuenta como volver. Los miembros cumplen las reglas en el board, las fichas, la edición en masa, los playbooks y las sugerencias de seguimiento de llamadas; owners, admins, los workflows, la API, las importaciones y el lifecycle automático no.',
      pt: 'Configurações do CRM › Vendas › Regras de pipeline agora cobre também o pipeline de leads e a etapa do ciclo de vida. Os leads têm as mesmas quatro regras dos negócios: não pular etapas, não voltar, criar só nas etapas escolhidas e limitar quem edita leads nas etapas escolhidas (os demais continuam vendo). Qualificado e desqualificado sempre são permitidos. Contatos e empresas podem ser impedidos de pular etapas do ciclo de vida ou voltar de uma que já alcançaram; esvaziar a etapa conta como voltar. Os membros cumprem as regras no quadro, nas páginas dos registros, na edição em massa, nos playbooks e nas sugestões de acompanhamento de chamadas; owners, admins, os workflows, a API, as importações e o lifecycle automático não.',
    },
  ],
} satisfies ChangelogEntry;
