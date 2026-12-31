import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-0200-crm-ticket-lists-workflows',
  date: '2026-12-31',
  title: {
    en: 'CRM: ticket lists in ticket workflows',
    es: 'CRM: listas de tickets en los workflows de tickets',
    pt: 'CRM: listas de tickets nos workflows de tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'A ticket workflow can now enroll only the tickets that are, or are not, in a ticket list (static or active), from its enrollment filters. Add to list and Remove from list also offer the static ticket lists and move the enrolled ticket, so a workflow can take a ticket out of Triage and put it in Done.',
      es: 'Un workflow de tickets ahora puede inscribir solo los tickets que están, o no están, en una lista de tickets (estática o dinámica), desde sus filtros de inscripción. Agregar a una lista y Quitar de una lista también ofrecen las listas estáticas de tickets y mueven el ticket inscripto, así un workflow puede sacar un ticket de Triage y ponerlo en Atendidos.',
      pt: 'Um workflow de tickets agora pode inscrever só os tickets que estão, ou não estão, em uma lista de tickets (estática ou dinâmica), pelos seus filtros de inscrição. Adicionar à lista e Remover da lista também oferecem as listas estáticas de tickets e movem o ticket inscrito, assim um workflow pode tirar um ticket de Triagem e colocá-lo em Atendidos.',
    },
  ],
} satisfies ChangelogEntry;
