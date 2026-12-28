import { getDb } from './db';
import { personalSpaceEnabled } from './personal-space';
import { ensureWorkspace, personalSpaceTarget } from './workspace';

/**
 * Lo del espacio personal oculto que necesita la base (lib/personal-space.ts tiene el switch).
 * Server-only.
 */

/** ¿El espacio propio de esta persona está oculto? (Es personal y es parte de otro workspace.) */
export async function personalSpaceHiddenFor(userId: string): Promise<boolean> {
  if (await personalSpaceEnabled()) return false;
  return (await personalSpaceTarget(userId, await ensureWorkspace(userId))) !== null;
}

/**
 * Líneas de Lines que la persona dejó en su espacio personal oculto (0 si no está oculto). Solo
 * se le dice a ella misma: es su espacio, el equipo no ve ni el número.
 */
export async function strandedPersonalLines(realId: string): Promise<number> {
  if (await personalSpaceEnabled()) return 0;
  const row = (await getDb().prepare('SELECT COUNT(*) AS n FROM groups_numbers WHERE user_id = ?').get(realId)) as { n: number } | undefined;
  const n = Number(row?.n ?? 0);
  if (!n) return 0;
  return (await personalSpaceTarget(realId, await ensureWorkspace(realId))) !== null ? n : 0;
}
