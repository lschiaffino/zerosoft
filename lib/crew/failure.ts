/**
 * Qué hacer con una tarea que falló: si tiene sentido volver a intentar la ronda tal cual y dónde se arregla la causa.
 * Volver a intentar sin arreglar nada repite el mismo error cuando la causa es de configuración (el entorno, la clave,
 * el tope, el token de GitHub); para esos se muestra primero dónde se arregla, y el reintento queda al lado.
 */

/** Dónde se arregla: ajustes de Crew (con su sección), las cuentas de GitHub en Fleet, o una pestaña de la tarea. */
export type FailureFix = 'envs' | 'spend' | 'keys' | 'github' | 'terminal' | 'changes';

export type FailureHelp = { retry: boolean; fix: FailureFix | null };

const FIX: Record<string, FailureFix> = {
  setup_failed: 'envs',
  spend_limit_reached: 'spend',
  runner_not_configured: 'keys',
  agent_not_available: 'keys',
  model_not_available: 'keys',
  github_unauthorized: 'github',
  github_no_write: 'github',
  repo_not_connected: 'github',
  agent_failed: 'terminal',
  changes_too_large: 'changes',
};

/** Fallas en las que repetir la ronda daría lo mismo: el agente volvería a dejar los mismos cambios. */
const NO_RETRY = new Set(['changes_too_large']);

export function failureHelp(code: string): FailureHelp {
  return { retry: !NO_RETRY.has(code), fix: FIX[code] ?? null };
}

/** A dónde lleva cada arreglo que no es una pestaña de la tarea. */
export const FIX_HREF: Partial<Record<FailureFix, string>> = {
  envs: '/app/crew/settings#cw-envs',
  spend: '/app/crew/settings#cw-spend',
  keys: '/app/crew/settings#cw-keys',
  github: '/app/fleet/settings',
};
