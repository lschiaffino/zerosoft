import LocalDate from '@/components/ui/LocalDate';
import type { SlaGoalState } from '@/lib/crm-ticket-sla-shared';

/**
 * Una meta de SLA del ticket: el estado (en curso, vence pronto, vencida,
 * cumplida, incumplida) con su color de texto y la fecha límite debajo.
 */
export default function TicketSlaStatus({ state, locale, label, dueLabel }: { state: SlaGoalState; locale: string; label: string; dueLabel: string }) {
  return (
    <span className="ticket-sla">
      <span className={`ticket-sla-state sla-${state.status}`}>{label}</span>
      <span className="muted ticket-sla-due">
        {dueLabel} <LocalDate value={state.dueAt} locale={locale} />
      </span>
    </span>
  );
}
