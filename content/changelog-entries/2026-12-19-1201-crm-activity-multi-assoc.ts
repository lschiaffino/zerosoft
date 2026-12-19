import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-19-1201-crm-activity-multi-assoc',
  date: '2026-12-19',
  title: {
    en: 'CRM: one activity on several contacts, companies and deals',
    es: 'CRM: una actividad en varios contactos, empresas y deals',
    pt: 'CRM: uma atividade em vários contatos, empresas e negócios',
  },
  items: [
    {
      product: 'crm',
      en: 'As in HubSpot, a note, call, meeting, email or task can be associated with several contacts, companies and deals at once. Open Associations on the activity card to add or remove records of each kind; the first one of each kind stays as the primary. The activity shows as its own on the timeline of every record it is associated with. What you log on a contact now also goes to up to five of its most recent open deals, ticked under Also associate with. Records a person cannot see are not named on the card and are kept when that person edits the associations.',
      es: 'Como en HubSpot, una nota, llamada, reunión, email o tarea se puede asociar a varios contactos, empresas y deals a la vez. Abrí Asociaciones en la tarjeta de la actividad para sumar o quitar registros de cada tipo; el primero de cada tipo queda como principal. La actividad aparece como propia en el timeline de cada registro asociado. Lo que registrás en un contacto ahora también va a hasta cinco de sus deals abiertos más recientes, tildados en Asociar también a. Los registros que una persona no ve no se nombran en la tarjeta y se conservan cuando esa persona edita las asociaciones.',
      pt: 'Como no HubSpot, uma nota, ligação, reunião, e-mail ou tarefa pode ser associada a vários contatos, empresas e negócios ao mesmo tempo. Abra Associações no cartão da atividade para adicionar ou remover registros de cada tipo; o primeiro de cada tipo fica como principal. A atividade aparece como própria no timeline de cada registro associado. O que você registra num contato agora também vai para até cinco dos negócios abertos mais recentes dele, marcados em Associar também a. Os registros que uma pessoa não vê não são nomeados no cartão e são mantidos quando essa pessoa edita as associações.',
    },
  ],
} satisfies ChangelogEntry;
