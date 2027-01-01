'use client';

import { useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { CRM_TICKET_PRIORITIES, type CrmTicketPriority } from '@/lib/crm-tickets-shared';
import { SLA_GOALS, SLA_MAX_MINUTES, SLA_UNITS, splitMinutes, type SlaGoal, type SlaPolicy, type SlaUnit } from '@/lib/crm-ticket-sla-shared';
import { saveTicketSlasAction } from './ticketSlaActions';

type Cell = { value: string; unit: SlaUnit };
type Grid = Record<CrmTicketPriority, Record<SlaGoal, Cell>>;

function toGrid(policy: SlaPolicy): Grid {
  const cell = (m: number | null | undefined, unit: SlaUnit): Cell => (m ? { ...splitMinutes(m), value: String(splitMinutes(m).value) } : { value: '', unit });
  return Object.fromEntries(
    CRM_TICKET_PRIORITIES.map((p) => [p, { response: cell(policy[p]?.response, 'hours'), close: cell(policy[p]?.close, 'days') }]),
  ) as Grid;
}

/** Minutos de una celda; null si está vacía, NaN si no es un plazo válido. */
function cellMinutes(c: Cell): number | null {
  const raw = c.value.trim().replace(',', '.');
  if (!raw) return null;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return NaN;
  const m = Math.round(n * SLA_UNITS[c.unit]);
  return m >= 1 && m <= SLA_MAX_MINUTES ? m : NaN;
}

/**
 * Ajustes › Ventas › SLAs de tickets (como los SLAs del help desk de HubSpot):
 * por prioridad, el plazo para la primera respuesta y para el cierre. Vacío =
 * sin meta. Solo admins guardan; el resto lo ve.
 */
export default function TicketSlaEditor({ initial, canEdit }: { initial: SlaPolicy; canEdit: boolean }) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [grid, setGrid] = useState<Grid>(() => toGrid(initial));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const set = (p: CrmTicketPriority, g: SlaGoal, patch: Partial<Cell>) => {
    setSaved(false);
    setGrid((prev) => ({ ...prev, [p]: { ...prev[p], [g]: { ...prev[p][g], ...patch } } }));
  };

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSaved(false);
    const policy: Record<string, { response: number | null; close: number | null }> = {};
    for (const p of CRM_TICKET_PRIORITIES) {
      const response = cellMinutes(grid[p].response);
      const close = cellMinutes(grid[p].close);
      if (Number.isNaN(response) || Number.isNaN(close)) {
        setError(t('ticketSla.invalid'));
        return;
      }
      policy[p] = { response, close };
    }
    setBusy(true);
    const res = await saveTicketSlasAction(policy).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const code = res && !res.ok ? res.error : '';
      setError(code && t.has(`errors.${code}`) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic'));
      return;
    }
    setGrid(toGrid(res.policy));
    setSaved(true);
    router.refresh();
  }

  return (
    <form className="ticket-sla-settings" onSubmit={save} data-testid="ticket-sla-settings">
      <div className="table-wrap">
        <table className="table table-compact ticket-sla-table">
          <thead>
            <tr>
              <th scope="col">{t('tickets.columns.priority')}</th>
              {SLA_GOALS.map((g) => (
                <th key={g} scope="col">
                  {t(`ticketSla.goal.${g}`)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {CRM_TICKET_PRIORITIES.map((p) => (
              <tr key={p} data-testid={`ticket-sla-row-${p}`}>
                <th scope="row">{t(`tickets.priority.${p}`)}</th>
                {SLA_GOALS.map((g) => {
                  const label = `${t(`ticketSla.goal.${g}`)} · ${t(`tickets.priority.${p}`)}`;
                  return (
                    <td key={g}>
                      <span className="ticket-sla-cell">
                        <input
                          className="input data ticket-sla-value"
                          inputMode="decimal"
                          value={grid[p][g].value}
                          placeholder="—"
                          disabled={!canEdit || busy}
                          aria-label={label}
                          data-testid={`ticket-sla-${p}-${g}`}
                          onChange={(e) => set(p, g, { value: e.target.value })}
                        />
                        <select
                          className="select ticket-sla-unit"
                          value={grid[p][g].unit}
                          disabled={!canEdit || busy}
                          aria-label={`${label} · ${t('ticketSla.unitLabel')}`}
                          data-testid={`ticket-sla-${p}-${g}-unit`}
                          onChange={(e) => set(p, g, { unit: e.target.value as SlaUnit })}
                        >
                          {(Object.keys(SLA_UNITS) as SlaUnit[]).map((u) => (
                            <option key={u} value={u}>
                              {t(`ticketSla.units.${u}`)}
                            </option>
                          ))}
                        </select>
                      </span>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="ui-help">{t('ticketSla.hint')}</p>
      {canEdit ? (
        <div className="ticket-sla-actions">
          <button type="submit" className="btn btn-primary btn-sm" disabled={busy} data-testid="ticket-sla-save">
            {t('ticketSla.save')}
          </button>
        </div>
      ) : (
        <p className="ui-help">{t('common.adminOnly')}</p>
      )}
      <p className={error ? 'ui-error' : 'ui-help'} role="status" aria-live="polite" data-testid="ticket-sla-status">
        {error ?? (saved ? t('ticketSla.saved') : null)}
      </p>
    </form>
  );
}
