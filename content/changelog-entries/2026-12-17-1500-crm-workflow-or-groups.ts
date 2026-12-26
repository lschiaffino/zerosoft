import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-17-1500-crm-workflow-or-groups',
  date: '2026-12-17',
  title: {
    en: 'CRM workflows: enrollment criteria with OR groups',
    es: 'Workflows del CRM: criterios de inscripción con grupos O',
    pt: 'Workflows do CRM: critérios de inscrição com grupos OU',
  },
  items: [
    {
      product: 'crm',
      en: 'Workflow enrollment filters and criteria can now be split into groups joined by OR, like the filter groups in HubSpot. Use "Add OR group" in the editor: a record enrolls when it meets every filter of at least one group. Enrolling the records that already meet the criteria follows the groups too, and the API takes a group number on each filter.',
      es: 'Los filtros y criterios de inscripción de un workflow ahora se pueden partir en grupos unidos por O, como los grupos de filtros de HubSpot. Usá "Agregar grupo O" en el editor: un registro se inscribe cuando cumple todos los filtros de al menos un grupo. Inscribir los registros que ya cumplen también sigue los grupos, y la API acepta un número de grupo en cada filtro.',
      pt: 'Os filtros e critérios de inscrição de um workflow agora podem ser divididos em grupos unidos por OU, como os grupos de filtros do HubSpot. Use "Adicionar grupo OU" no editor: um registro é inscrito quando cumpre todos os filtros de pelo menos um grupo. Inscrever os registros que já cumprem também segue os grupos, e a API aceita um número de grupo em cada filtro.',
    },
  ],
} satisfies ChangelogEntry;
