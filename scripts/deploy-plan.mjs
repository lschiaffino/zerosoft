/**
 * Deploys de producción por tanda (docs/deploys.md): qué hacer con la cabeza de main según lo que sirve
 * zerosoft.ai y los deploys de producción recientes. Sin red ni efectos: lo usa scripts/deploy-main.mjs y lo
 * prueban los tests (tests/unit/deploy-plan.test.ts).
 */

/** Estados de Vercel de un deploy que todavía no terminó. */
export const PENDING_STATES = new Set(['QUEUED', 'INITIALIZING', 'BUILDING']);

/**
 * @param {{
 *   mainSha: string,
 *   servedSha: string | null,
 *   deployments: { id: string, sha: string | null, state: string, createdAt: number }[],
 *   force?: boolean,
 * }} input
 * @returns {{ action: 'live' } | { action: 'wait', id: string, sameSha: boolean } | { action: 'promote', id: string } | { action: 'create' }}
 *   - live: zerosoft.ai ya sirve main; no hace falta construir.
 *   - wait: hay un deploy de producción en curso (del mismo commit o de otro): esperarlo antes de decidir. Dos
 *     builds a la vez terminan en desorden y gana el último en terminar, aunque sea el commit más viejo.
 *   - promote: ese commit ya está construido (READY) pero el dominio sirve otro: promoverlo, sin construir.
 *   - create: construir main.
 */
export function planDeploy({ mainSha, servedSha, deployments, force = false }) {
  if (!force && servedSha && servedSha === mainSha) return { action: 'live' };
  const recent = [...deployments].sort((a, b) => b.createdAt - a.createdAt);
  const pending = recent.find((d) => PENDING_STATES.has(d.state));
  if (pending) return { action: 'wait', id: pending.id, sameSha: pending.sha === mainSha };
  if (!force) {
    const built = recent.find((d) => d.sha === mainSha && d.state === 'READY');
    if (built) return { action: 'promote', id: built.id };
  }
  return { action: 'create' };
}

/** Próxima corrida programada de la tanda (cron `7 *\/2 * * *`, UTC) después de `now`. GitHub puede atrasarla unos minutos. */
export function nextBatchAt(now = new Date()) {
  const t = new Date(now);
  t.setUTCMinutes(7, 0, 0);
  while (t <= now || t.getUTCHours() % 2 !== 0) t.setUTCHours(t.getUTCHours() + 1);
  return t;
}
