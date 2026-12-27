import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-25-1517-crm-calls-page',
  date: '2026-12-25',
  title: {
    en: 'CRM: a Calls page for the whole team',
    es: 'CRM: una página de Llamadas para todo el equipo',
    pt: 'CRM: uma página de Chamadas para toda a equipe',
  },
  items: [
    {
      product: 'crm',
      en: 'The CRM has a new Calls page under Activity, like the calls index in HubSpot. It lists the calls logged on a contact, company or deal and the ones made from the browser, newest first, with the views All calls, My calls, Today and This week. Filter by date, owner, outcome, direction and channel (WhatsApp, SMS, LinkedIn and postal touches are one filter away), or search by title, notes, contact, phone or company. Filters, sort and columns save as views like on the other lists. The outcome changes right in the row, and the title opens the record. Each person only sees calls of records they can see.',
      es: 'El CRM tiene una página nueva, Llamadas, dentro de Actividad, como el índice de llamadas de HubSpot. Lista las llamadas registradas en un contacto, una empresa o un deal y las hechas desde el navegador, de la más reciente a la más vieja, con las vistas Todas las llamadas, Mis llamadas, Hoy y Esta semana. Se filtra por fecha, responsable, resultado, dirección y canal (los toques por WhatsApp, SMS, LinkedIn y correo postal están a un filtro), o se busca por título, notas, contacto, teléfono o empresa. Los filtros, el orden y las columnas se guardan como vistas, igual que en los otros listados. El resultado se cambia en la misma fila y el título abre el registro. Cada persona ve solo las llamadas de registros que puede ver.',
      pt: 'O CRM tem uma página nova, Chamadas, dentro de Atividade, como o índice de chamadas do HubSpot. Ela lista as chamadas registradas em um contato, uma empresa ou um negócio e as feitas pelo navegador, da mais recente para a mais antiga, com as visualizações Todas as chamadas, Minhas chamadas, Hoje e Esta semana. Dá para filtrar por data, responsável, resultado, direção e canal (os toques por WhatsApp, SMS, LinkedIn e correio estão a um filtro), ou buscar por título, notas, contato, telefone ou empresa. Os filtros, a ordem e as colunas são salvos como visualizações, como nas outras listagens. O resultado muda na própria linha e o título abre o registro. Cada pessoa vê só as chamadas de registros que pode ver.',
    },
  ],
} satisfies ChangelogEntry;
