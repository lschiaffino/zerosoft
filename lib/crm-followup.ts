/**
 * "Crear una tarea de seguimiento" al mandar un email o registrar una llamada,
 * una reunión, un email o una nota (como el tilde de HubSpot): cuándo vence
 * según lo elegido. Los plazos en días hábiles saltean sábados y domingos.
 */
export const FOLLOW_UP_OPTIONS = ['today', 'tomorrow', 'bd2', 'bd3', 'w1', 'w2', 'm1', 'm3'] as const;
export type FollowUpOption = (typeof FOLLOW_UP_OPTIONS)[number];

/** Lo que HubSpot trae tildado por defecto: en 3 días hábiles. */
export const FOLLOW_UP_DEFAULT: FollowUpOption = 'bd3';

export function isFollowUpOption(v: unknown): v is FollowUpOption {
  return typeof v === 'string' && (FOLLOW_UP_OPTIONS as readonly string[]).includes(v);
}

function addBusinessDays(from: Date, days: number): Date {
  const d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  let left = days;
  while (left > 0) {
    d.setDate(d.getDate() + 1);
    const dow = d.getDay();
    if (dow !== 0 && dow !== 6) left -= 1;
  }
  return d;
}

/** Fecha de vencimiento (YYYY-MM-DD, en el día local de `from`) de una tarea de seguimiento. */
export function followUpDueDate(option: FollowUpOption, from: Date = new Date()): string {
  let d = new Date(from.getFullYear(), from.getMonth(), from.getDate());
  if (option === 'tomorrow') d.setDate(d.getDate() + 1);
  else if (option === 'bd2') d = addBusinessDays(d, 2);
  else if (option === 'bd3') d = addBusinessDays(d, 3);
  else if (option === 'w1') d.setDate(d.getDate() + 7);
  else if (option === 'w2') d.setDate(d.getDate() + 14);
  else if (option === 'm1' || option === 'm3') {
    // Un mes después, el mismo día; si ese mes es más corto, su último día (31 de enero → 28 de febrero).
    const day = d.getDate();
    const target = new Date(d.getFullYear(), d.getMonth() + (option === 'm1' ? 1 : 3), 1);
    const last = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate();
    target.setDate(Math.min(day, last));
    d = target;
  }
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}
