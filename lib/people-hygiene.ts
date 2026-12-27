/** Higiene de datos: qué fichas activas tienen vacíos que rompen el directorio, el organigrama o los reportes. */

export const HYGIENE_CHECKS = ['manager', 'department', 'location', 'jobTitle', 'startDate', 'workEmail', 'timezone'] as const;
export type HygieneCheck = (typeof HYGIENE_CHECKS)[number];

export interface HygieneInput {
  id: string;
  name: string;
  status: string;
  manager_id: string | null;
  department: string;
  location: string;
  job_title: string;
  start_date: string | null;
  work_email: string;
  timezone?: string;
}

export interface HygieneIssue {
  check: HygieneCheck;
  count: number;
  /** Las primeras fichas con el vacío, para abrirlas desde el reporte. */
  people: Array<{ id: string; name: string }>;
}

export interface HygieneReport {
  /** Fichas activas revisadas. */
  checked: number;
  /** Fichas activas con al menos un vacío. */
  incomplete: number;
  issues: HygieneIssue[];
}

const SAMPLE = 5;

const empty = (v: string | null | undefined) => !v || !v.trim();

export function dataHygiene(all: HygieneInput[]): HygieneReport {
  const active = all.filter((r) => r.status !== 'terminated');
  // Una sola persona sin manager es la cabeza del organigrama: no es un vacío.
  const noManager = active.filter((r) => !r.manager_id);
  const missing: Record<HygieneCheck, (r: HygieneInput) => boolean> = {
    manager: (r) => noManager.length > 1 && !r.manager_id,
    department: (r) => empty(r.department),
    location: (r) => empty(r.location),
    jobTitle: (r) => empty(r.job_title),
    startDate: (r) => empty(r.start_date),
    workEmail: (r) => empty(r.work_email),
    timezone: (r) => empty(r.timezone),
  };
  const flagged = new Set<string>();
  const issues: HygieneIssue[] = [];
  for (const check of HYGIENE_CHECKS) {
    const hit = active.filter(missing[check]);
    if (hit.length === 0) continue;
    for (const r of hit) flagged.add(r.id);
    issues.push({ check, count: hit.length, people: hit.slice(0, SAMPLE).map((r) => ({ id: r.id, name: r.name })) });
  }
  issues.sort((a, b) => b.count - a.count);
  return { checked: active.length, incomplete: flagged.size, issues };
}
