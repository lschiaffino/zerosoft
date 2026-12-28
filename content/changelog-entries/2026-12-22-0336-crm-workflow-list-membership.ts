import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-0336-crm-workflow-list-membership',
  date: '2026-12-22',
  title: {
    en: 'CRM: enroll records in a workflow by list membership',
    es: 'CRM: inscribir registros en un workflow según la lista en la que están',
    pt: 'CRM: inscrever registros em um workflow pela lista em que estão',
  },
  items: [
    {
      product: 'crm',
      en: 'Workflow enrollment filters and criteria can now look at list membership, like in HubSpot: in the editor, set a filter to List membership, pick a list of contacts, companies or deals, and choose "is a member of" or "is not a member of". It works with static and active lists, also on the contact, company or deal of the enrolled record. When a record is added to or removed from a static list, workflows that enroll by criteria check it right away, and with re-enrollment on, a record that leaves the list and comes back enters again. Enrolling the records that already meet the criteria takes it into account too.',
      es: 'Los filtros y criterios de inscripción de un workflow ahora pueden mirar la pertenencia a una lista, como en HubSpot: en el editor, poné un filtro en Pertenencia a una lista, elegí una lista de contactos, empresas o deals, y elegí "es miembro de" o "no es miembro de". Anda con listas estáticas y dinámicas, también sobre el contacto, la empresa o el deal del registro inscripto. Cuando un registro entra o sale de una lista estática, los workflows que inscriben por criterios lo revisan en el momento, y con la reinscripción prendida un registro que sale de la lista y vuelve entra de nuevo. Inscribir los registros que ya cumplen los criterios también lo tiene en cuenta.',
      pt: 'Os filtros e critérios de inscrição de um workflow agora podem olhar a participação em uma lista, como no HubSpot: no editor, coloque um filtro em Participação em uma lista, escolha uma lista de contatos, empresas ou negócios, e escolha "é membro de" ou "não é membro de". Funciona com listas estáticas e dinâmicas, também sobre o contato, a empresa ou o negócio do registro inscrito. Quando um registro entra ou sai de uma lista estática, os workflows que inscrevem por critérios o verificam na hora, e com a reinscrição ligada um registro que sai da lista e volta entra de novo. Inscrever os registros que já cumprem os critérios também leva isso em conta.',
    },
  ],
} satisfies ChangelogEntry;
