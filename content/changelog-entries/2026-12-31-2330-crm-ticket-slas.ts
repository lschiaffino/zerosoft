import type { ChangelogEntry } from '../changelog';

export default {
  id: '2026-12-31-crm-ticket-slas',
  date: '2026-12-31',
  title: {
    en: 'CRM: SLAs for tickets',
    es: 'CRM: SLAs para los tickets',
    pt: 'CRM: SLAs para os tickets',
  },
  items: [
    {
      product: 'crm',
      en: 'Admins set, for each ticket priority, how long the team has to send a first response and to close the ticket (Settings › Sales › Ticket SLAs). Each ticket shows when each goal is due and whether it is on track, due soon, overdue, met or missed, with a mark next to the stage when a goal is overdue or due soon. The tickets table has an SLA column and an SLA filter for overdue or due-soon tickets, and the board and the view export use the same filter. The first response is the first email or outgoing call logged on the ticket, and time counts around the clock.',
      es: 'Los admins ponen, por prioridad de ticket, cuánto tiempo tiene el equipo para dar la primera respuesta y para cerrar el ticket (Ajustes › Ventas › SLAs de tickets). Cada ticket muestra cuándo vence cada meta y si está en curso, vence pronto, venció, se cumplió o no, con una marca al lado de la etapa cuando una meta venció o está por vencer. La tabla de tickets tiene una columna SLA y un filtro SLA para los vencidos o por vencer, y el tablero y la exportación de la vista usan el mismo filtro. La primera respuesta es el primer email o la primera llamada saliente registrada en el ticket, y el tiempo corre las 24 horas.',
      pt: 'Os admins definem, por prioridade de ticket, quanto tempo a equipe tem para dar a primeira resposta e para fechar o ticket (Ajustes › Vendas › SLAs de tickets). Cada ticket mostra quando vence cada meta e se está no prazo, vence em breve, atrasou, foi cumprida ou não, com uma marca ao lado da etapa quando uma meta atrasou ou vence em breve. A tabela de tickets tem uma coluna SLA e um filtro SLA para os atrasados ou que vencem em breve, e o quadro e a exportação da visualização usam o mesmo filtro. A primeira resposta é o primeiro email ou a primeira ligação de saída registrada no ticket, e o tempo conta 24 horas por dia.',
    },
  ],
} satisfies ChangelogEntry;
