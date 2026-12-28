import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-23-1440-crm-workflow-active-list-reenroll',
  date: '2026-12-23',
  title: {
    en: 'CRM: workflows re-enroll records that rejoin an active list',
    es: 'CRM: los workflows reinscriben los registros que vuelven a una lista activa',
    pt: 'CRM: os workflows reinscrevem os registros que voltam a uma lista ativa',
  },
  items: [
    {
      product: 'crm',
      en: 'A workflow that enrolls records when they are a member of an active list, with re-enrollment on, now enrolls a record again when a change takes it out of the list and a later change puts it back, like it already did for static lists. A change while the record stays in the list does not re-enroll it.',
      es: 'Un workflow que inscribe registros cuando son miembros de una lista activa, con la reinscripción prendida, ahora vuelve a inscribir un registro cuando un cambio lo saca de la lista y otro cambio después lo vuelve a poner, como ya hacía con las listas estáticas. Un cambio mientras el registro sigue en la lista no lo reinscribe.',
      pt: 'Um workflow que inscreve registros quando são membros de uma lista ativa, com a reinscrição ligada, agora inscreve de novo um registro quando uma mudança o tira da lista e outra mudança depois o coloca de volta, como já fazia com as listas estáticas. Uma mudança enquanto o registro continua na lista não o reinscreve.',
    },
  ],
} satisfies ChangelogEntry;
