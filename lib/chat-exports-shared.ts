/**
 * Lines e Inbox: exportaciones programadas (puro: lo usan el servidor, la pantalla de ajustes y los tests).
 *
 * Una exportación es un CSV que sale por mail cada día, cada semana o cada mes, a la hora elegida en la zona de quien
 * la armó. Lines exporta chats, tickets o tareas del workspace (a los admins que se elijan, cada uno con lo que ve);
 * Inbox, los chats o los mensajes del período de la persona, solo a ella. Las horas se calculan con las mismas reglas
 * que los mensajes recurrentes (lib/groups-recurrence.ts).
 */
import { isValidTimezone, nextRun, normalizeRule, type RecurrenceRule } from './groups-recurrence';

export type ExportApp = 'lines' | 'inbox';
export type ExportKind = 'chats' | 'tickets' | 'tasks' | 'messages';
export const EXPORT_KINDS: Record<ExportApp, readonly ExportKind[]> = {
  lines: ['chats', 'tickets', 'tasks'],
  inbox: ['chats', 'messages'],
};
export const EXPORT_FREQS = ['daily', 'weekly', 'monthly'] as const;
export type ExportFreq = (typeof EXPORT_FREQS)[number];
/** Exportaciones por workspace (Lines) o por persona (Inbox). */
export const MAX_EXPORTS = 10;
export const MAX_RECIPIENTS = 10;
/** El día del mes llega hasta el 28: así sale todos los meses el mismo día. */
export const MAX_DAY_OF_MONTH = 28;

export type ExportStatus = '' | 'sent' | 'failed' | 'no_recipients';

export interface ExportScheduleInput {
  kind: ExportKind;
  freq: ExportFreq;
  /** "HH:MM" en `timezone`. */
  time: string;
  /** 0 = domingo (semanal). */
  weekday: number;
  /** 1 a 28 (mensual). */
  dayOfMonth: number;
  timezone: string;
  /** Lines: ids de admins del workspace. Inbox: vacío (va a la persona). */
  recipients: string[];
}

export interface ExportScheduleDto extends ExportScheduleInput {
  id: string;
  createdBy: string;
  createdAt: string;
  nextRunAt: string | null;
  lastRunAt: string | null;
  lastStatus: ExportStatus;
  lastRows: number;
}

export class ExportInputError extends Error {
  constructor(public code: string) {
    super(code);
  }
}

const HM = /^([01]\d|2[0-3]):([0-5]\d)$/;

/** Valida y limpia lo que manda la pantalla. Lanza ExportInputError con el código si algo no sirve. */
export function cleanExportInput(app: ExportApp, raw: unknown): ExportScheduleInput {
  const r = (raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const kind = EXPORT_KINDS[app].find((k) => k === r.kind);
  if (!kind) throw new ExportInputError('invalid_export_kind');
  const freq = EXPORT_FREQS.find((f) => f === r.freq);
  if (!freq) throw new ExportInputError('invalid_recurrence');
  const time = String(r.time ?? '09:00').trim().padStart(5, '0');
  if (!HM.test(time)) throw new ExportInputError('invalid_time');
  const weekday = Math.round(Number(r.weekday ?? 1));
  if (!(weekday >= 0 && weekday <= 6)) throw new ExportInputError('invalid_days');
  const dayOfMonth = Math.round(Number(r.dayOfMonth ?? 1));
  if (!(dayOfMonth >= 1 && dayOfMonth <= MAX_DAY_OF_MONTH)) throw new ExportInputError('invalid_day_of_month');
  const tz = String(r.timezone ?? '').trim();
  const timezone = tz && tz.length <= 64 && isValidTimezone(tz) ? tz : 'UTC';
  const list = Array.isArray(r.recipients) ? r.recipients : [];
  const recipients = app === 'inbox' ? [] : [...new Set(list.filter((x): x is string => typeof x === 'string' && x.length > 0 && x.length <= 100))];
  if (app === 'lines' && recipients.length === 0) throw new ExportInputError('export_no_recipients');
  if (recipients.length > MAX_RECIPIENTS) throw new ExportInputError('export_too_many_recipients');
  return { kind, freq, time, weekday: freq === 'weekly' ? weekday : 1, dayOfMonth: freq === 'monthly' ? dayOfMonth : 1, timezone, recipients };
}

/** La regla de recurrencia de la exportación (las mismas cuentas que los recurrentes). */
export function exportRule(s: Pick<ExportScheduleInput, 'freq' | 'time' | 'weekday' | 'dayOfMonth'>): RecurrenceRule {
  return normalizeRule({ freq: s.freq, time: s.time, days: [s.weekday], dayOfMonth: s.dayOfMonth });
}

/** La próxima vez que sale, estrictamente después de `after`. */
export function nextExportRun(s: Pick<ExportScheduleInput, 'freq' | 'time' | 'weekday' | 'dayOfMonth' | 'timezone'>, after: Date): Date | null {
  return nextRun(exportRule(s), s.timezone, after);
}

/** Desde cuándo entran los mensajes del período (Inbox › mensajes): el día, la semana o el mes antes de la corrida. */
export function exportPeriodStart(freq: ExportFreq, runAt: Date): Date {
  const d = new Date(runAt.getTime());
  if (freq === 'daily') d.setUTCDate(d.getUTCDate() - 1);
  else if (freq === 'weekly') d.setUTCDate(d.getUTCDate() - 7);
  else d.setUTCMonth(d.getUTCMonth() - 1);
  return d;
}

/** El nombre del archivo adjunto: app, qué y el día (UTC) de la corrida. */
export function exportFilename(app: ExportApp, kind: ExportKind, runAt: Date): string {
  return `${app}-${kind}-${runAt.toISOString().slice(0, 10)}.csv`;
}
