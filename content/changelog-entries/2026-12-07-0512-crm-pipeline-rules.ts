import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-07-crm-pipeline-rules',
  date: '2026-12-07',
  title: {
    en: 'CRM: pipeline rules to stop skipping stages and moving deals back',
    es: 'CRM: reglas de pipeline para no saltear etapas ni volver deals atrás',
    pt: 'CRM: regras de pipeline para não pular etapas nem voltar negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins set pipeline rules in CRM Settings › Sales, as in HubSpot: restrict deals from skipping stages and restrict deals from moving backwards, for all stages or only the ones you choose. Members then move deals one stage at a time from the board, the deal page, the table, the preview and bulk edits; stages they cannot reach show as unavailable on the deal page, and the board says why a move did not happen. Moving to won or lost is always allowed and a closed deal can reopen in any stage. Owners and admins, workflows, the API and imports are not limited.',
      es: 'Los admins configuran reglas de pipeline en Ajustes del CRM › Ventas, como en HubSpot: no dejar que los deals salteen etapas y no dejar que vuelvan atrás, en todas las etapas o solo en las que elijas. Desde ahí los miembros mueven los deals de a una etapa desde el board, la ficha del deal, la tabla, la vista previa y la edición en masa; las etapas a las que no pueden ir aparecen deshabilitadas en la ficha, y el board avisa por qué no se movió un deal. Pasar a ganado o perdido siempre se puede y un deal cerrado se puede reabrir en cualquier etapa. Owners y admins, los workflows, la API y las importaciones no tienen estas reglas.',
      pt: 'Os admins configuram regras de pipeline em Configurações do CRM › Vendas, como no HubSpot: não deixar os deals pularem etapas e não deixar que voltem, em todas as etapas ou só nas que você escolher. A partir daí os membros movem os deals uma etapa por vez no quadro, na página do deal, na tabela, na prévia e na edição em massa; as etapas que não podem alcançar aparecem indisponíveis na página do deal, e o quadro avisa por que um deal não se moveu. Passar para ganho ou perdido sempre é permitido e um deal fechado pode ser reaberto em qualquer etapa. Owners e admins, os workflows, a API e as importações não têm essas regras.',
    },
  ],
} satisfies ChangelogEntry;
