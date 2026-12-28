import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-22-2108-crm-workflow-wait-list',
  date: '2026-12-22',
  title: {
    en: 'CRM: a workflow can wait until a record joins a list',
    es: 'CRM: un workflow puede esperar a que un registro entre en una lista',
    pt: 'CRM: um workflow pode esperar um registro entrar em uma lista',
  },
  items: [
    {
      product: 'crm',
      en: 'The wait action in workflows has a new event, Joins a list, like the list membership delay in HubSpot: pick a static or active list of contacts, companies or deals and a time limit. The workflow goes on as soon as the enrolled record, or its contact, company or deal, is in that list, and if it already is, it does not wait. Static lists count the moment someone adds the record; active lists count when a change puts it in the list, and are checked once more when time runs out. As with the other events, the actions below can run only if it joined or only if time ran out.',
      es: 'La acción de espera de los workflows tiene un evento nuevo, Entra en una lista, como la espera por pertenencia a una lista de HubSpot: elegí una lista estática o dinámica de contactos, empresas o deals y un tiempo límite. El workflow sigue apenas el registro inscripto, o su contacto, empresa o deal, está en esa lista, y si ya está, no espera. Las listas estáticas cuentan en el momento en que alguien agrega el registro; las dinámicas, cuando un cambio lo pone en la lista, y se miran una vez más al vencer el tiempo. Como con los otros eventos, las acciones de abajo pueden correr solo si entró o solo si se venció el tiempo.',
      pt: 'A ação de espera dos workflows tem um evento novo, Entra em uma lista, como a espera por participação em lista do HubSpot: escolha uma lista estática ou dinâmica de contatos, empresas ou negócios e um tempo limite. O workflow segue assim que o registro inscrito, ou o seu contato, empresa ou negócio, está nessa lista, e se já estiver, não espera. As listas estáticas contam no momento em que alguém adiciona o registro; as dinâmicas, quando uma mudança coloca o registro na lista, e são verificadas mais uma vez quando o tempo acaba. Como nos outros eventos, as ações abaixo podem rodar só se entrou ou só se o tempo acabou.',
    },
  ],
} satisfies ChangelogEntry;
