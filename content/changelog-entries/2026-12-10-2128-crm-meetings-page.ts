import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-10-2128-crm-meetings-page',
  date: '2026-12-10',
  title: {
    en: 'CRM: a Meetings page for the whole team',
    es: 'CRM: una página de Reuniones para todo el equipo',
    pt: 'CRM: uma página de Reuniões para toda a equipe',
  },
  items: [
    {
      product: 'crm',
      en: 'The CRM has a new Meetings page under Activity, like the meetings index in HubSpot. It lists the meetings booked with Cal, synced from a connected calendar or logged on a record, with tabs for Upcoming, Today, This week, Past and All meetings, filters by owner and outcome, and a search that also matches the contact and the company. The outcome changes right in the row, the title opens the associated record, and Log meeting (or the C key) records one without leaving the page. The Calendar view shows a week from Monday to Sunday with each meeting in its day, and moves to the previous, next or current week. Each person only sees meetings of records they can see.',
      es: 'El CRM tiene una página nueva, Reuniones, dentro de Actividad, como el índice de reuniones de HubSpot. Lista las reuniones agendadas con Cal, las que llegan de un calendario conectado y las registradas en un registro, con pestañas para Próximas, Hoy, Esta semana, Pasadas y Todas, filtros por responsable y resultado, y una búsqueda que también encuentra el contacto y la empresa. El resultado se cambia en la misma fila, el título abre el registro asociado y Registrar reunión (o la tecla C) carga una sin salir de la página. La vista Calendario muestra una semana de lunes a domingo con cada reunión en su día, y pasa a la semana anterior, la siguiente o la actual. Cada persona ve solo las reuniones de registros que puede ver.',
      pt: 'O CRM tem uma página nova, Reuniões, dentro de Atividade, como o índice de reuniões do HubSpot. Ela lista as reuniões agendadas pelo Cal, as que chegam de um calendário conectado e as registradas em um registro, com abas para Próximas, Hoje, Esta semana, Anteriores e Todas, filtros por responsável e resultado, e uma busca que também encontra o contato e a empresa. O resultado muda na própria linha, o título abre o registro associado e Registrar reunião (ou a tecla C) cria uma sem sair da página. A visualização Calendário mostra uma semana de segunda a domingo com cada reunião no seu dia, e vai para a semana anterior, a próxima ou a atual. Cada pessoa vê só as reuniões de registros que pode ver.',
    },
  ],
} satisfies ChangelogEntry;
