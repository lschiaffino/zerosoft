import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-11-0258-crm-meetings-day-month',
  date: '2026-12-11',
  title: {
    en: 'CRM Meetings: day and month calendar',
    es: 'Reuniones del CRM: calendario por día y por mes',
    pt: 'Reuniões do CRM: calendário por dia e por mês',
  },
  items: [
    {
      product: 'crm',
      en: 'The Calendar view of CRM › Meetings now switches between Day, Week and Month, like the meetings calendar in HubSpot. Day lists that day\'s meetings by time with the outcome editable in place. Month shows whole weeks from Monday to Sunday with the first meetings of each day and how many more there are; on a phone each day shows its count. Clicking a day opens its agenda, and switching period keeps the day you were looking at. The filters apply to every period.',
      es: 'La vista Calendario de CRM › Reuniones ahora pasa entre Día, Semana y Mes, como el calendario de reuniones de HubSpot. Día lista las reuniones de ese día por hora, con el resultado editable ahí mismo. Mes muestra semanas enteras de lunes a domingo con las primeras reuniones de cada día y cuántas más hay; en el teléfono cada día muestra cuántas tiene. Un clic en un día abre su agenda, y al cambiar de período se mantiene el día que estabas mirando. Los filtros valen para todos los períodos.',
      pt: 'A visualização Calendário de CRM › Reuniões agora alterna entre Dia, Semana e Mês, como o calendário de reuniões do HubSpot. Dia lista as reuniões daquele dia por horário, com o resultado editável ali mesmo. Mês mostra semanas inteiras de segunda a domingo com as primeiras reuniões de cada dia e quantas mais existem; no celular cada dia mostra quantas tem. Um clique em um dia abre a agenda dele, e ao trocar de período o dia que você estava vendo se mantém. Os filtros valem para todos os períodos.',
    },
  ],
} satisfies ChangelogEntry;
