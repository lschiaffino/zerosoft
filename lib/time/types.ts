/**
 * Time (registro de horas, contra Harvest): tipos y reglas puras, sin base,
 * para que los tests las prueben solas.
 *
 * Reglas que importan:
 * - Una entrada es de una persona, en un día (`spent_date`, la fecha local de
 *   quien la carga) y contra un proyecto y una tarea del mismo workspace.
 * - Un cronómetro corriendo es una entrada con `timer_started_at`. Cada persona
 *   tiene como mucho uno: arrancar otro para el que estaba.
 * - Una entrada no pasa de 24 horas.
 * - Es facturable si el proyecto y la tarea lo son; el monto sale de la tarifa
 *   por hora del proyecto.
 *
 * Sin imports de Node: la interfaz usa las mismas funciones.
 */
export const MAX_ENTRY_MINUTES = 24 * 60;
export const MAX_NAME = 120;
export const MAX_NOTES = 2000;
/** Monedas de las tarifas (una por workspace). */
export const CURRENCIES = ['USD', 'EUR', 'ARS', 'BRL', 'MXN', 'CLP', 'COP', 'UYU', 'PEN', 'GBP', 'CAD', 'AUD'] as const;
export type Currency = (typeof CURRENCIES)[number];

export type TimeErrorCode = 'invalid_input' | 'not_found' | 'forbidden' | 'project_archived' | 'task_archived' | 'too_long' | 'in_use' | 'duplicate' | 'not_assigned' | 'task_not_in_project' | 'locked' | 'timer_running' | 'empty_week' | 'bad_state';

export class TimeError extends Error {
  constructor(
    public code: TimeErrorCode,
    public status: number,
  ) {
    super(code);
  }
}

/** Quién actúa: workspace (id del dueño), persona y si administra. */
export interface TimeActor {
  ws: string;
  person: string;
  admin: boolean;
  name: string;
  email: string;
}

/** "YYYY-MM-DD" válido (fecha real, no solo el formato). */
export function isIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/** Suma días a una fecha "YYYY-MM-DD" (en UTC, sin husos de por medio). */
export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Lunes de la semana de una fecha. */
export function weekStart(date: string): string {
  const dow = new Date(`${date}T00:00:00Z`).getUTCDay(); // 0 = domingo
  return addDays(date, dow === 0 ? -6 : 1 - dow);
}

/** Los siete días (lunes a domingo) de la semana de una fecha. */
export function weekDays(date: string): string[] {
  const start = weekStart(date);
  return Array.from({ length: 7 }, (_, i) => addDays(start, i));
}

/** Primer y último día del mes de una fecha. */
export function monthRange(date: string): { from: string; to: string } {
  const from = `${date.slice(0, 7)}-01`;
  const [y, m] = from.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from, to: `${date.slice(0, 7)}-${String(last).padStart(2, '0')}` };
}

/**
 * Lo que la persona escribe como duración, en minutos: "1:30", "1.5", "1,5",
 * "90m", "2h", "1h 30m", "1h30", ".5", "2 horas", "30 min", "45" (horas si es un
 * número suelto, como en Harvest). null si no se entiende, es negativo o pasa de 24 horas.
 */
export function parseDuration(raw: string): number | null {
  const s = raw.trim().toLowerCase().replace(/\s+/g, ' ');
  if (!s) return null;
  // Número con o sin cero adelante (".5"); unidades en inglés, español y portugués.
  const num = String.raw`(\d+(?:[.,]\d+)?|[.,]\d+)`;
  const hours = String.raw`h(?:s|rs?|ours?|oras?)?`;
  const mins = String.raw`m(?:in(?:s|utes?|utos?)?)?`;
  const hoursOf = (n: string) => Math.round(Number(n.replace(',', '.')) * 60);
  let minutes: number | null = null;
  let m: RegExpExecArray | null;
  if ((m = /^(\d{1,2}):(\d{1,2})$/.exec(s))) {
    const mm = Number(m[2]);
    if (mm >= 60) return null;
    minutes = Number(m[1]) * 60 + mm;
  } else if ((m = new RegExp(`^${num} ?${hours}(?: ?(\\d+) ?(${mins})?)?$`).exec(s))) {
    // "1h30": los minutos sin unidad después de las horas tienen que ser menos de 60.
    if (m[2] && !m[3] && Number(m[2]) >= 60) return null;
    minutes = hoursOf(m[1]) + Number(m[2] ?? 0);
  } else if ((m = new RegExp(`^(\\d+) ?${mins}$`).exec(s))) {
    minutes = Number(m[1]);
  } else if ((m = new RegExp(`^${num}$`).exec(s))) {
    minutes = hoursOf(m[1]);
  }
  if (minutes === null || !Number.isFinite(minutes) || minutes < 0 || minutes > MAX_ENTRY_MINUTES) return null;
  return minutes;
}

/** Minutos como "h:mm" (lo que muestra Harvest): 90 → "1:30". */
export function formatMinutes(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

/** Minutos de una entrada contando el cronómetro que corre. */
export function liveMinutes(entry: { minutes: number; timerStartedAt: string | null }, now: number): number {
  if (!entry.timerStartedAt) return entry.minutes;
  const started = Date.parse(entry.timerStartedAt);
  if (Number.isNaN(started)) return entry.minutes;
  return Math.min(MAX_ENTRY_MINUTES, entry.minutes + Math.max(0, Math.floor((now - started) / 60_000)));
}

/** Monto facturable en centavos: minutos facturables por la tarifa por hora (centavos). */
export function billableCents(minutes: number, rateCents: number | null): number {
  if (!rateCents || minutes <= 0) return 0;
  return Math.round((minutes * rateCents) / 60);
}

export type ReportGroup = 'project' | 'client' | 'task' | 'person';
export const REPORT_GROUPS: readonly ReportGroup[] = ['project', 'client', 'task', 'person'];

/** Una fila de entrada para el reporte, ya con los nombres. */
export interface ReportEntry {
  id: string;
  date: string;
  personId: string;
  personName: string;
  projectId: string;
  projectName: string;
  clientId: string | null;
  clientName: string | null;
  taskId: string;
  taskName: string;
  notes: string;
  minutes: number;
  billable: boolean;
  rateCents: number | null;
}

export interface ReportRow {
  key: string;
  label: string;
  minutes: number;
  billableMinutes: number;
  amountCents: number;
}

export interface ReportTotals {
  minutes: number;
  billableMinutes: number;
  amountCents: number;
}

/** Agrupa entradas por proyecto, cliente, tarea o persona, de más a menos horas. */
export function summarize(entries: ReportEntry[], group: ReportGroup): { rows: ReportRow[]; totals: ReportTotals } {
  const map = new Map<string, ReportRow>();
  const totals: ReportTotals = { minutes: 0, billableMinutes: 0, amountCents: 0 };
  for (const e of entries) {
    const [key, label] =
      group === 'project' ? [e.projectId, e.projectName] : group === 'client' ? [e.clientId ?? '', e.clientName ?? ''] : group === 'task' ? [e.taskId, e.taskName] : [e.personId, e.personName];
    const row = map.get(key) ?? { key, label, minutes: 0, billableMinutes: 0, amountCents: 0 };
    const amount = e.billable ? billableCents(e.minutes, e.rateCents) : 0;
    row.minutes += e.minutes;
    totals.minutes += e.minutes;
    if (e.billable) {
      row.billableMinutes += e.minutes;
      totals.billableMinutes += e.minutes;
    }
    row.amountCents += amount;
    totals.amountCents += amount;
    map.set(key, row);
  }
  const rows = [...map.values()].sort((a, b) => b.minutes - a.minutes || a.label.localeCompare(b.label));
  return { rows, totals };
}

function csvCell(value: string | number): string {
  const s = String(value);
  // Una celda que empieza con =, +, - o @ se lee como fórmula en una planilla.
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

/** CSV del detalle (una fila por entrada), con encabezados en el idioma de la persona. */
export function entriesCsv(
  entries: ReportEntry[],
  headers: Record<'date' | 'person' | 'client' | 'project' | 'task' | 'notes' | 'hours' | 'billable' | 'amount', string>,
  yes: string,
  no: string,
): string {
  const head = [headers.date, headers.person, headers.client, headers.project, headers.task, headers.notes, headers.hours, headers.billable, headers.amount];
  const lines = [head.map(csvCell).join(',')];
  for (const e of entries) {
    const amount = e.billable ? billableCents(e.minutes, e.rateCents) / 100 : 0;
    lines.push([e.date, e.personName, e.clientName ?? '', e.projectName, e.taskName, e.notes, (e.minutes / 60).toFixed(2), e.billable ? yes : no, amount.toFixed(2)].map(csvCell).join(','));
  }
  return `${lines.join('\r\n')}\r\n`;
}

/** Nombre limpio: una línea, sin espacios de más, acotado. */
/**
 * El cliente que ya tiene ese nombre (mismas reglas que el servidor: espacios
 * colapsados y sin distinguir mayúsculas), para reusarlo en vez de crear un
 * duplicado que el servidor rechaza.
 */
export function findClientByName<T extends { name: string }>(clients: readonly T[], raw: unknown): T | null {
  const name = cleanName(raw).toLowerCase();
  if (!name) return null;
  return clients.find((c) => cleanName(c.name).toLowerCase() === name) ?? null;
}

export function cleanName(raw: unknown, max = MAX_NAME): string {
  return String(raw ?? '')
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

/* ---------- Hoja semanal (vista Week de Harvest) ---------- */

/** Lo mínimo de una entrada que la grilla necesita. */
export interface GridEntry {
  id: string;
  date: string;
  projectId: string;
  taskId: string;
  notes: string;
  minutes: number;
  timerStartedAt: string | null;
}

/** Una fila de la grilla: un proyecto con una tarea. */
export interface RowKey {
  projectId: string;
  taskId: string;
}

export interface WeekRow<E extends GridEntry = GridEntry> extends RowKey {
  key: string;
  /** Entradas de cada día de la semana (puede haber varias en un día). */
  cells: Record<string, E[]>;
}

export const rowKey = (r: RowKey) => `${r.projectId}|${r.taskId}`;

/**
 * Filas de la semana: una por proyecto y tarea con horas, en el orden en que se
 * cargaron, y después las agregadas a mano (sin horas todavía) que no estén.
 */
export function weekRows<E extends GridEntry>(entries: E[], days: string[], extra: RowKey[] = []): WeekRow<E>[] {
  const map = new Map<string, WeekRow<E>>();
  const blank = (r: RowKey): WeekRow<E> => ({
    key: rowKey(r),
    projectId: r.projectId,
    taskId: r.taskId,
    cells: Object.fromEntries(days.map((d) => [d, [] as E[]])),
  });
  for (const e of entries) {
    if (!days.includes(e.date)) continue;
    const k = rowKey(e);
    const row = map.get(k) ?? blank(e);
    row.cells[e.date].push(e);
    map.set(k, row);
  }
  for (const r of extra) if (!map.has(rowKey(r))) map.set(rowKey(r), blank(r));
  return [...map.values()];
}

/**
 * Qué hacer al escribir en una celda (`minutes` null = la vació):
 * - varias entradas o un cronómetro corriendo: se edita en el día (`locked`);
 * - vacía y sin horas: nada; vacía con horas: entrada nueva;
 * - una entrada: se cambia; vaciarla la borra, salvo que tenga notas (queda en 0).
 */
export type CellPlan = { kind: 'none' } | { kind: 'locked' } | { kind: 'create'; minutes: number } | { kind: 'update'; id: string; minutes: number } | { kind: 'delete'; id: string };

export function cellPlan(cell: GridEntry[], minutes: number | null): CellPlan {
  if (cell.length > 1 || cell.some((e) => e.timerStartedAt)) return { kind: 'locked' };
  const next = minutes ?? 0;
  const cur = cell[0];
  if (!cur) return next > 0 ? { kind: 'create', minutes: next } : { kind: 'none' };
  if (next === cur.minutes) return { kind: 'none' };
  if (next === 0 && !cur.notes.trim()) return { kind: 'delete', id: cur.id };
  return { kind: 'update', id: cur.id, minutes: next };
}

/* ---------- Equipo y tareas de un proyecto ---------- */

/** Una tarea elegida para un proyecto, con su facturable en ese proyecto. */
export interface ProjectTask {
  taskId: string;
  billable: boolean;
}

/** Quién carga horas en un proyecto y con qué tareas. */
export interface ProjectAssignments {
  /** true: todas las personas con Time. */
  everyone: boolean;
  /** Personas elegidas (vacío con `everyone`). */
  people: string[];
  /** true: todas las tareas activas del workspace. */
  allTasks: boolean;
  /** Tareas elegidas (vacío con `allTasks`). */
  tasks: ProjectTask[];
}

/** La persona puede cargar horas en el proyecto. */
export function canTrackOn(p: Pick<ProjectAssignments, 'everyone' | 'people'>, person: string): boolean {
  return p.everyone || p.people.includes(person);
}

/**
 * Tareas activas con las que se cargan horas en el proyecto, en el orden de la
 * lista del workspace y con el facturable de ese proyecto.
 */
export function tasksForProject<T extends { id: string; billable: boolean; archived: boolean }>(p: Pick<ProjectAssignments, 'allTasks' | 'tasks'> | null | undefined, tasks: T[]): T[] {
  const active = tasks.filter((x) => !x.archived);
  if (!p || p.allTasks) return active;
  const chosen = new Map(p.tasks.map((x) => [x.taskId, x.billable]));
  return active.filter((x) => chosen.has(x.id)).map((x) => ({ ...x, billable: chosen.get(x.id)! }));
}

/* ---------- Aprobación de horas (por semana) ---------- */

/** Estado de la semana de una persona. `open`: nunca se envió (no tiene fila). */
export type SheetStatus = 'open' | 'submitted' | 'approved' | 'returned';
export const SHEET_STATUSES: readonly SheetStatus[] = ['open', 'submitted', 'approved', 'returned'];

/** Acciones sobre una semana: la persona envía y retira; quien administra aprueba, devuelve y reabre. */
export type SheetAction = 'submit' | 'withdraw' | 'approve' | 'return' | 'reopen';
export const SHEET_ACTIONS: readonly SheetAction[] = ['submit', 'withdraw', 'approve', 'return', 'reopen'];
export const MAX_SHEET_NOTE = 1000;

/** Las entradas de una semana pendiente o aprobada no se crean, editan ni borran. */
export function sheetLocked(status: SheetStatus | null | undefined): boolean {
  return status === 'submitted' || status === 'approved';
}

/** Quién puede hacer qué desde cada estado, y a qué estado lleva (`open` = se borra la fila). */
const TRANSITIONS: Record<SheetAction, { from: readonly SheetStatus[]; to: SheetStatus; admin: boolean }> = {
  submit: { from: ['open', 'returned'], to: 'submitted', admin: false },
  withdraw: { from: ['submitted'], to: 'open', admin: false },
  approve: { from: ['submitted'], to: 'approved', admin: true },
  return: { from: ['submitted'], to: 'returned', admin: true },
  reopen: { from: ['approved'], to: 'returned', admin: true },
};

/**
 * Siguiente estado de una semana, o el error: `forbidden` si la acción es de
 * quien administra, `bad_state` si no se puede desde el estado actual.
 * Enviar y retirar son siempre de la propia semana.
 */
export function nextSheetStatus(action: SheetAction, current: SheetStatus, opts: { admin: boolean; own: boolean }): SheetStatus | TimeErrorCode {
  const rule = TRANSITIONS[action];
  if (rule.admin ? !opts.admin : !opts.own) return 'forbidden';
  if (!rule.from.includes(current)) return 'bad_state';
  return rule.to;
}

export type SheetShortcut = 'new' | 'prev' | 'next' | 'today' | 'help';

/**
 * Atajos de la hoja de horas, como Harvest (N abre una entrada nueva en Día y
 * una fila nueva en Semana; las flechas mueven un día o una semana; ? muestra la
 * lista). Se ignoran con Ctrl, Cmd o Alt apretado y cuando el foco está en un
 * campo editable o en un diálogo, para no robarle teclas a quien escribe. Shift
 * solo vale para el ?, que en muchos teclados lo necesita.
 */
export function sheetShortcut(e: { key: string; ctrlKey?: boolean; metaKey?: boolean; altKey?: boolean; shiftKey?: boolean }, typing: boolean): SheetShortcut | null {
  if (typing || e.ctrlKey || e.metaKey || e.altKey) return null;
  if (e.key === '?') return 'help';
  if (e.shiftKey) return null;
  switch (e.key) {
    case 'n':
    case 'N':
      return 'new';
    case 'ArrowLeft':
      return 'prev';
    case 'ArrowRight':
      return 'next';
    case 't':
    case 'T':
      return 'today';
    default:
      return null;
  }
}

/** Lo mínimo de un elemento que mira `shortcutBlocked` (así se prueba sin DOM). */
export type ShortcutTarget = { tagName: string; isContentEditable?: boolean; closest: (selector: string) => unknown };

/**
 * El foco está donde una tecla suelta no es un atajo: un campo editable o
 * cualquier diálogo abierto. Los diálogos de Time son <dialog> nativos, que no
 * llevan el atributo role, así que se buscan los dos.
 */
export function shortcutBlocked(el: ShortcutTarget | null): boolean {
  if (!el) return false;
  if (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)) return true;
  return Boolean(el.closest('dialog, [role="dialog"], [role="alertdialog"]'));
}

/** La lista del diálogo de atajos (?), por vista. Los textos van en time.shortcuts. */
export const SHEET_SHORTCUT_GROUPS = [
  { id: 'general', items: [{ id: 'help', keys: ['?'] }, { id: 'close', keys: ['Esc'] }] },
  { id: 'day', items: [{ id: 'newEntry', keys: ['N'] }, { id: 'prevNextDay', keys: ['←', '→'] }, { id: 'today', keys: ['T'] }] },
  {
    id: 'week',
    items: [
      { id: 'addRow', keys: ['N'] },
      { id: 'prevNextWeek', keys: ['←', '→'] },
      { id: 'thisWeek', keys: ['T'] },
      { id: 'saveCell', keys: ['Enter'] },
      { id: 'undoCell', keys: ['Esc'] },
    ],
  },
] as const;
