import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-2300-track-linear-view-day-filters',
  date: '2027-01-01',
  title: {
    en: 'Track: Linear views with "Due date is today" keep that filter when you import them',
    es: 'Track: las vistas de Linear con "Vencimiento es hoy" conservan ese filtro al importarlas',
    pt: 'Track: as visualizações do Linear com "Vencimento é hoje" mantêm esse filtro ao importá-las',
  },
  items: [
    {
      product: 'track',
      en: 'When you import saved views from Linear, a date filter that is or is not a day (Today, Yesterday or a date) on due date, created or updated now becomes the same "is" or "is not" filter in Track. Before, it was left out, so a "Due today" view showed every issue. A filter that picks several days of the same date still counts as not imported.',
      es: 'Cuando importás vistas guardadas de Linear, un filtro de fecha que es o no es un día (Hoy, Ayer o una fecha) en vencimiento, creado o actualizado ahora pasa al mismo filtro "es" o "no es" de Track. Antes quedaba afuera, y una vista "Vence hoy" mostraba todos los issues. Un filtro que elige varios días de la misma fecha sigue contando como no importado.',
      pt: 'Quando você importa visualizações salvas do Linear, um filtro de data que é ou não é um dia (Hoje, Ontem ou uma data) em vencimento, criado ou atualizado agora vira o mesmo filtro "é" ou "não é" do Track. Antes ele ficava de fora, e uma visualização "Vence hoje" mostrava todos os issues. Um filtro que escolhe vários dias da mesma data continua contando como não importado.',
    },
  ],
} satisfies ChangelogEntry;
