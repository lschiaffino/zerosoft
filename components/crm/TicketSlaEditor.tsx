'use client';

import { useEffect, useMemo, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { CRM_TICKET_PRIORITIES, type CrmTicketPriority } from '@/lib/crm-tickets-shared';
import {
  SLA_GOALS,
  SLA_MAX_HOLIDAYS,
  SLA_MAX_MINUTES,
  SLA_UNITS,
  dayMinutes,
  defaultSlaHours,
  hhmm,
  splitMinutes,
  type SlaBusinessHours,
  type SlaGoal,
  type SlaPolicy,
  type SlaUnit,
} from '@/lib/crm-ticket-sla-shared';
import { saveTicketSlasAction } from './ticketSlaActions';

type Cell = { value: string; unit: SlaUnit };
type Grid = Record<CrmTicketPriority, Record<SlaGoal, Cell>>;
type DayRow = { open: boolean; start: string; end: string };
type HoursForm = { on: boolean; timezone: string; days: DayRow[]; holidays: string[] };

/** Lunes primero, domingo al final (como el horario de HubSpot). */
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0] as const;

function toGrid(policy: SlaPolicy): Grid {
  const cell = (m: number | null | undefined, unit: SlaUnit): Cell => (m ? { ...splitMinutes(m), value: String(splitMinutes(m).value) } : { value: '', unit });
  return Object.fromEntries(
    CRM_TICKET_PRIORITIES.map((p) => [p, { response: cell(policy[p]?.response, 'hours'), close: cell(policy[p]?.close, 'days') }]),
  ) as Grid;
}

function browserZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  } catch {
    return 'UTC';
  }
}

function toHoursForm(hours: SlaBusinessHours | null | undefined, fallbackZone: string): HoursForm {
  const base = hours ?? defaultSlaHours(fallbackZone);
  return {
    on: !!hours,
    timezone: base.timezone,
    days: base.days.map((d, i) => {
      // Un día cerrado muestra el horario del lunes (o 9 a 18) para abrirlo con un click.
      const like = d ?? base.days[1] ?? { start: 540, end: 1080 };
      return { open: !!d || (!hours && i >= 1 && i <= 5), start: hhmm(like.start), end: like.end === 1440 ? '00:00' : hhmm(like.end) };
    }),
    holidays: [...base.holidays],
  };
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

/** El horario del formulario listo para guardar; null si está en 24 horas, 'invalid' si no sirve. */
function hoursPayload(h: HoursForm): SlaBusinessHours | null | 'invalid' {
  if (!h.on) return null;
  const days = h.days.map((d) => {
    if (!d.open) return null;
    // El fin '00:00' es la medianoche del final del día.
    const start = dayMinutes(d.start);
    const end = d.end === '00:00' ? 1440 : dayMinutes(d.end);
    return start < end ? { start, end } : ('bad' as const);
  });
  if (days.includes('bad') || !days.some(Boolean)) return 'invalid';
  return { timezone: h.timezone, days: days as SlaBusinessHours['days'], holidays: h.holidays };
}

/**
 * Ajustes › Ventas › SLAs de tickets (como los SLAs del help desk de HubSpot):
 * por prioridad, el plazo para la primera respuesta y para el cierre, y si el
 * tiempo corre las 24 horas o solo en horario laboral (días, horas, zona y
 * feriados). Vacío = sin meta. Solo admins guardan; el resto lo ve.
 */
export default function TicketSlaEditor({ initial, canEdit }: { initial: SlaPolicy; canEdit: boolean }) {
  const t = useTranslations('crm');
  const locale = useLocale();
  const router = useRouter();
  const [grid, setGrid] = useState<Grid>(() => toGrid(initial));
  const [hours, setHours] = useState<HoursForm>(() => toHoursForm(initial.hours, 'UTC'));
  const [zones, setZones] = useState<string[]>([]);
  const [holiday, setHoliday] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
    setZones(all);
    // Sin horario guardado, propone la zona del navegador (en el servidor no se sabe).
    if (!initial.hours) setHours((h) => ({ ...h, timezone: browserZone() }));
  }, [initial.hours]);

  const dayNames = useMemo(() => {
    const fmt = new Intl.DateTimeFormat(locale, { weekday: 'long', timeZone: 'UTC' });
    // 2023-01-01 fue domingo: el índice es el día de la semana (0 = domingo).
    return Array.from({ length: 7 }, (_, i) => fmt.format(new Date(Date.UTC(2023, 0, 1 + i))));
  }, [locale]);
  const dateFmt = useMemo(() => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }), [locale]);

  const touch = () => setSaved(false);
  const set = (p: CrmTicketPriority, g: SlaGoal, patch: Partial<Cell>) => {
    touch();
    setGrid((prev) => ({ ...prev, [p]: { ...prev[p], [g]: { ...prev[p][g], ...patch } } }));
  };
  const setDay = (i: number, patch: Partial<DayRow>) => {
    touch();
    setHours((h) => ({ ...h, days: h.days.map((d, j) => (j === i ? { ...d, ...patch } : d)) }));
  };
  const addHoliday = () => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(holiday)) return;
    touch();
    setHours((h) => (h.holidays.includes(holiday) ? h : { ...h, holidays: [...h.holidays, holiday].sort().slice(-SLA_MAX_HOLIDAYS) }));
    setHoliday('');
  };
  const removeHoliday = (d: string) => {
    touch();
    setHours((h) => ({ ...h, holidays: h.holidays.filter((x) => x !== d) }));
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
    const payload = hoursPayload(hours);
    if (payload === 'invalid') {
      setError(t('ticketSla.hours.invalid'));
      return;
    }
    setBusy(true);
    const res = await saveTicketSlasAction(policy, payload).catch(() => null);
    setBusy(false);
    if (!res?.ok) {
      const code = res && !res.ok ? res.error : '';
      setError(code === 'invalid_sla_hours' ? t('ticketSla.hours.invalid') : code && t.has(`errors.${code}`) ? t(`errors.${code}` as 'errors.generic') : t('errors.generic'));
      return;
    }
    setGrid(toGrid(res.policy));
    setHours(toHoursForm(res.hours, hours.timezone));
    setSaved(true);
    router.refresh();
  }

  const disabled = !canEdit || busy;
  const zoneList = zones.includes(hours.timezone) ? zones : [hours.timezone, ...zones];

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
                          disabled={disabled}
                          aria-label={label}
                          data-testid={`ticket-sla-${p}-${g}`}
                          onChange={(e) => set(p, g, { value: e.target.value })}
                        />
                        <select
                          className="select ticket-sla-unit"
                          value={grid[p][g].unit}
                          disabled={disabled}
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

      <fieldset className="access-vis ticket-sla-clock" disabled={disabled} data-testid="ticket-sla-clock">
        <legend className="section-label">{t('ticketSla.hours.title')}</legend>
        {(['always', 'business'] as const).map((mode) => (
          <label key={mode} className="access-radio">
            <input
              type="radio"
              name="ticket-sla-clock"
              value={mode}
              checked={hours.on === (mode === 'business')}
              onChange={() => {
                touch();
                setHours((h) => ({ ...h, on: mode === 'business' }));
              }}
              data-testid={`ticket-sla-clock-${mode}`}
            />
            <span className="access-vis-text">
              <strong>{t(`ticketSla.hours.${mode}`)}</strong>
              <span className="ui-help">{t(`ticketSla.hours.${mode}Desc`)}</span>
            </span>
          </label>
        ))}
      </fieldset>

      {hours.on && (
        <div className="ticket-sla-hours" data-testid="ticket-sla-hours">
          <label className="ticket-sla-zone">
            <span className="section-label">{t('ticketSla.hours.timezone')}</span>
            <select
              className="select"
              value={hours.timezone}
              disabled={disabled}
              data-testid="ticket-sla-timezone"
              onChange={(e) => {
                touch();
                setHours((h) => ({ ...h, timezone: e.target.value }));
              }}
            >
              {zoneList.map((z) => (
                <option key={z} value={z}>
                  {z.replace(/_/g, ' ')}
                </option>
              ))}
            </select>
          </label>
          <div className="ticket-sla-days" role="list" aria-label={t('ticketSla.hours.days')}>
            {DAY_ORDER.map((i) => {
              const d = hours.days[i];
              const name = dayNames[i];
              return (
                <div key={i} className="ticket-sla-day" role="listitem" data-off={!d.open || undefined} data-testid={`ticket-sla-day-${i}`}>
                  <label className="ui-check">
                    <input type="checkbox" checked={d.open} disabled={disabled} onChange={(e) => setDay(i, { open: e.target.checked })} data-testid={`ticket-sla-day-${i}-open`} />
                    <span>{name}</span>
                  </label>
                  <input
                    type="time"
                    className="input data"
                    value={d.start}
                    disabled={disabled || !d.open}
                    aria-label={t('ticketSla.hours.from', { day: name })}
                    data-testid={`ticket-sla-day-${i}-start`}
                    onChange={(e) => setDay(i, { start: e.target.value })}
                  />
                  <span className="ticket-sla-day-sep" aria-hidden="true">
                    –
                  </span>
                  <input
                    type="time"
                    className="input data"
                    value={d.end}
                    disabled={disabled || !d.open}
                    aria-label={t('ticketSla.hours.to', { day: name })}
                    data-testid={`ticket-sla-day-${i}-end`}
                    onChange={(e) => setDay(i, { end: e.target.value })}
                  />
                </div>
              );
            })}
          </div>
          <div className="ticket-sla-holidays">
            <span className="section-label">{t('ticketSla.hours.holidays')}</span>
            <div className="ticket-sla-holiday-add">
              <input
                type="date"
                className="input data"
                value={holiday}
                disabled={disabled}
                aria-label={t('ticketSla.hours.holidayDate')}
                data-testid="ticket-sla-holiday-input"
                onChange={(e) => setHoliday(e.target.value)}
                onKeyDown={(e) => {
                  // Enter en la fecha agrega el feriado (no guarda todo el formulario).
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    addHoliday();
                  }
                }}
              />
              <button type="button" className="btn btn-ghost btn-sm" disabled={disabled || !holiday} onClick={addHoliday} data-testid="ticket-sla-holiday-add">
                {t('ticketSla.hours.addHoliday')}
              </button>
            </div>
            {hours.holidays.length ? (
              <ul className="ticket-sla-holiday-list">
                {hours.holidays.map((d) => {
                  const label = dateFmt.format(new Date(`${d}T00:00:00Z`));
                  return (
                    <li key={d} data-testid="ticket-sla-holiday" data-date={d}>
                      <span>{label}</span>
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        disabled={disabled}
                        aria-label={t('ticketSla.hours.removeHoliday', { date: label })}
                        data-testid="ticket-sla-holiday-remove"
                        onClick={() => removeHoliday(d)}
                      >
                        {t('ticketSla.hours.remove')}
                      </button>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="ui-help">{t('ticketSla.hours.noHolidays')}</p>
            )}
          </div>
        </div>
      )}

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
