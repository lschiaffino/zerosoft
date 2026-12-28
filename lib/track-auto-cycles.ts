/**
 * Track — cycles automáticos por proyecto.
 *
 * Con cycle_auto activo, el tick horario (una vez por día y proyecto, con
 * claim en cycle_auto_day) se asegura de que haya un cycle en curso y uno
 * próximo, de cycle_weeks semanas, y completa los cycles ya terminados: lo
 * sin terminar pasa al cycle en curso (completeCycle deja la actividad y
 * marca completed_at, así no se vuelve a procesar).
 */
import { getDb } from './db';
import type { TrackCycleRow, TrackProjectRow } from './db';
import { completeCycle, createCycle, listCycles, updateCycle } from './track-data';
import { planAutoCycles } from './track-recurrence';
import { activeCycle, overlappingCycle } from './track-tasks';

export interface AutoCycleResult {
  created: number;
  rolledOver: number;
}

/** Crea los cycles que faltan y arrastra lo sin terminar de los que ya cerraron. */
export async function syncAutoCycles(project: TrackProjectRow, today: string): Promise<AutoCycleResult> {
  const result: AutoCycleResult = { created: 0, rolledOver: 0 };
  if (!project.cycle_auto || project.status !== 'active') return result;
  let cycles = await listCycles(project.id);
  const plan = planAutoCycles(cycles, today, project.cycle_weeks ?? 2, project.cycle_name ?? '', {
    cooldownWeeks: project.cycle_cooldown ?? 0,
    upcoming: project.cycle_upcoming ?? 1,
    startDay: project.cycle_start_day ?? null,
  });
  for (const c of plan) {
    // Vuelve a leer: si otro proceso ya creó uno en ese rango, no se pisa.
    cycles = await listCycles(project.id);
    if (overlappingCycle(cycles, c.startAt, c.endAt)) continue;
    await createCycle(project.id, { name: c.name, startAt: c.startAt, endAt: c.endAt });
    result.created++;
  }
  cycles = await listCycles(project.id);
  // Durante el enfriamiento no hay uno en curso: lo sin terminar va al próximo.
  const current =
    activeCycle(cycles, today) ??
    cycles.filter((c: TrackCycleRow) => c.start_at.slice(0, 10) > today).sort((a, b) => a.start_at.localeCompare(b.start_at))[0];
  const ended = cycles.filter((c: TrackCycleRow) => !c.completed_at && c.end_at.slice(0, 10) < today);
  for (const c of ended) {
    // Claim: solo un proceso completa cada cycle.
    const claimed = await getDb()
      .prepare('UPDATE track_cycles SET completed_at = ? WHERE id = ? AND completed_at IS NULL')
      .run(new Date().toISOString(), c.id);
    if (!claimed.changes) continue;
    const res = await completeCycle(c.id, current && current.id !== c.id ? current.id : null);
    if (res.ok) result.rolledOver += res.moved;
  }
  return result;
}

/**
 * Al cambiar la duración, el enfriamiento o cuántos próximos, como en Linear:
 * los cycles próximos (empiezan después de hoy y no están completados) se
 * vuelven a fechar con la configuración nueva, en orden y con el mismo id, así
 * sus issues y enlaces van con ellos. Si bajaron los próximos, sobran: se
 * borran solo los vacíos (los últimos primero); uno con issues nunca se borra.
 * El actual y los pasados no se tocan. Lo que falta lo crea syncAutoCycles.
 */
export async function rescheduleAutoCycles(project: TrackProjectRow, today: string): Promise<AutoCycleResult & { moved: number; removed: number }> {
  const result = { created: 0, rolledOver: 0, moved: 0, removed: 0 };
  if (!project.cycle_auto || project.status !== 'active') return result;
  const db = getDb();
  const cycles = await listCycles(project.id);
  const used = new Set(
    ((await db
      .prepare('SELECT DISTINCT cycle_id FROM track_issues WHERE project_id = ? AND cycle_id IS NOT NULL')
      .all(project.id)) as Array<{ cycle_id: string }>).map((r) => r.cycle_id),
  );
  let future = cycles
    .filter((c) => c.start_at.slice(0, 10) > today && !c.completed_at)
    .sort((a, b) => a.start_at.localeCompare(b.start_at));
  const futureIds = new Set(future.map((c) => c.id));
  const kept = cycles.filter((c) => !futureIds.has(c.id));
  const busy = future.filter((c) => used.has(c.id)).length;
  const plan = planAutoCycles(kept, today, project.cycle_weeks ?? 2, project.cycle_name ?? '', {
    cooldownWeeks: project.cycle_cooldown ?? 0,
    // Los que tienen issues siempre tienen lugar.
    upcoming: Math.max(project.cycle_upcoming ?? 1, busy),
    startDay: project.cycle_start_day ?? null,
  });
  // Lo que arranca hoy (sin uno en curso) lo crea syncAutoCycles; acá solo los próximos.
  const slots = plan.filter((c) => c.startAt > today);
  const label = (project.cycle_name ?? '').trim() || 'Cycle';
  const auto = new RegExp(`^${label.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\d+$`);
  let surplus = future.length - slots.length;
  for (const c of [...future].reverse()) {
    if (surplus <= 0) break;
    if (used.has(c.id)) continue;
    // Se borra solo si sigue vacío (nadie le sumó un issue mientras tanto).
    const res = await db
      .prepare('DELETE FROM track_cycles WHERE id = ? AND NOT EXISTS (SELECT 1 FROM track_issues WHERE cycle_id = ?)')
      .run(c.id, c.id);
    if (res.changes) {
      future = future.filter((f) => f.id !== c.id);
      result.removed++;
      surplus--;
    }
  }
  for (let i = 0; i < future.length && i < slots.length; i++) {
    const c = future[i];
    const slot = slots[i];
    // El nombre automático ("Cycle 4") sigue la numeración; uno puesto a mano se respeta.
    const name = auto.test(c.name.trim()) ? slot.name : c.name;
    if (c.start_at.slice(0, 10) === slot.startAt && c.end_at.slice(0, 10) === slot.endAt && c.name === name) continue;
    await updateCycle(c.id, { name, startAt: slot.startAt, endAt: slot.endAt });
    result.moved++;
  }
  const synced = await syncAutoCycles(project, today);
  result.created = synced.created;
  result.rolledOver = synced.rolledOver;
  return result;
}

/** Corrida del tick:proyectos con cycles automáticos que hoy todavía no se revisaron. */
export async function runAutoCycles(opts: { now?: Date; limit?: number } = {}): Promise<AutoCycleResult & { projects: number }> {
  const day = (opts.now ?? new Date()).toISOString().slice(0, 10);
  const db = getDb();
  const rows = (await db
    .prepare(
      `SELECT * FROM track_projects
       WHERE cycle_auto = 1 AND status = 'active' AND (cycle_auto_day IS NULL OR cycle_auto_day != ?)
       LIMIT ?`,
    )
    .all(day, Math.min(Math.max(opts.limit ?? 200, 1), 1000))) as TrackProjectRow[];
  const total = { created: 0, rolledOver: 0, projects: 0 };
  for (const project of rows) {
    const claimed = await db
      .prepare('UPDATE track_projects SET cycle_auto_day = ? WHERE id = ? AND (cycle_auto_day IS NULL OR cycle_auto_day != ?)')
      .run(day, project.id, day);
    if (!claimed.changes) continue;
    try {
      const r = await syncAutoCycles(project, day);
      total.created += r.created;
      total.rolledOver += r.rolledOver;
      total.projects++;
    } catch {
      // Un proyecto con error no frena al resto; mañana se vuelve a intentar.
    }
  }
  return total;
}
