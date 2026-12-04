/**
 * ¿Corre bajo los e2e de Playwright (o los tests)? Lo usan los atajos que solo
 * existen para las pruebas: la identidad de prueba (cookie zs_e2e_as, lib/session.ts)
 * y las apps "Próximamente" abiertas (lib/workspace-apps.ts). Falla cerrado:
 *
 * - CI (next start del build de producción) o NODE_ENV=test (vitest).
 * - Local con `E2E_DEV=1 npx playwright test`: playwright.config.ts levanta
 *   `next dev` con E2E_DEV_SERVER=1. Solo vale con NODE_ENV=development, así que
 *   en un build de producción (`next start`, Vercel) esa variable no hace nada.
 * - Nunca en Vercel, aunque alguna de las variables estuviera puesta.
 */
export function isE2eTestEnv(): boolean {
  if (process.env.VERCEL_ENV || process.env.VERCEL) return false;
  if (Boolean(process.env.CI) || process.env.NODE_ENV === 'test') return true;
  return process.env.E2E_DEV_SERVER === '1' && process.env.NODE_ENV === 'development';
}

/**
 * ¿Es el servidor de los e2e, donde todo request es el mismo usuario demo (DEMO_MODE)? Ahí un límite por persona
 * pasa a ser un límite de toda la parte de la suite: decenas de specs cambian el aspecto y se lo comparten, y cuál
 * choca depende de qué specs caen juntos. Falla cerrado como isE2eTestEnv (nunca en Vercel, ni en un deploy de demo).
 */
export function isSharedDemoE2e(): boolean {
  // Lo mismo que pide la identidad de prueba (lib/session.ts): DEMO_MODE como lo toma la sesión (en producción solo con
  // DEMO_MODE_ALLOW_PRODUCTION) y E2E_IDENTITY_COOKIE=1, que solo pone playwright.config.ts. Un contenedor con CI=true no alcanza.
  const demo = process.env.DEMO_MODE === 'true' && (process.env.NODE_ENV !== 'production' || process.env.DEMO_MODE_ALLOW_PRODUCTION === 'true');
  return demo && process.env.E2E_IDENTITY_COOKIE === '1' && isE2eTestEnv();
}
