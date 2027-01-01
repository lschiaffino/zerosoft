import type { ChangelogEntry } from '../changelog';

export default {
  id: '2027-01-01-crm-ticket-sla-hours',
  date: '2027-01-01',
  title: {
    en: 'CRM: ticket SLAs in business hours',
    es: 'CRM: SLAs de tickets en horario laboral',
    pt: 'CRM: SLAs de tickets no horário comercial',
  },
  items: [
    {
      product: 'crm',
      en: 'Ticket SLAs can count only business hours (Settings › Sales › Ticket SLAs › When time counts). Admins pick the time zone, the opening and closing time of each day of the week, and holidays. Nights, closed days and holidays do not count: a ticket created on Friday evening starts its clock on Monday morning. The due date and status on the ticket, the SLA column, the overdue and due-soon filter, the board and the view export all use the same hours. Around the clock is still the default.',
      es: 'Los SLAs de tickets pueden contar solo el horario laboral (Ajustes › Ventas › SLAs de tickets › Cuándo corre el tiempo). Los admins eligen la zona horaria, a qué hora abre y cierra cada día de la semana y los feriados. Las noches, los días cerrados y los feriados no cuentan: un ticket creado el viernes a la noche empieza a correr el lunes a la mañana. La fecha límite y el estado en la ficha, la columna SLA, el filtro de vencidos y por vencer, el tablero y la exportación de la vista usan el mismo horario. Por defecto el tiempo sigue corriendo las 24 horas.',
      pt: 'Os SLAs de tickets podem contar só o horário comercial (Ajustes › Vendas › SLAs de tickets › Quando o tempo conta). Os admins escolhem o fuso horário, a que horas abre e fecha cada dia da semana e os feriados. Noites, dias fechados e feriados não contam: um ticket criado na sexta à noite começa a contar na segunda de manhã. A data limite e o status na página, a coluna SLA, o filtro de atrasados e que vencem em breve, o quadro e a exportação da visualização usam o mesmo horário. O padrão continua sendo 24 horas por dia.',
    },
  ],
} satisfies ChangelogEntry;
