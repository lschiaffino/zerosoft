/**
 * Tope de memoria (MB) del `next dev` que levanta el e2e con E2E_DEV=1 (playwright.config.ts).
 * E2E_DEV_HEAP_MB lo sube en máquinas donde 3072 no alcanza y el server se reinicia a mitad de las pruebas
 * (p. ej. E2E_DEV_HEAP_MB=5120). Un valor que no sea un entero entre 1024 y 16384 se ignora y queda el default.
 * CI no usa E2E_DEV (corre next start), así que esto no lo cambia.
 */
export const E2E_DEV_HEAP_DEFAULT_MB = 3072;
export const E2E_DEV_HEAP_MIN_MB = 1024;
export const E2E_DEV_HEAP_MAX_MB = 16384;

export function e2eDevHeapMb(raw: string | undefined): number {
  const value = raw?.trim();
  if (!value || !/^\d+$/.test(value)) return E2E_DEV_HEAP_DEFAULT_MB;
  const mb = Number(value);
  return mb >= E2E_DEV_HEAP_MIN_MB && mb <= E2E_DEV_HEAP_MAX_MB ? mb : E2E_DEV_HEAP_DEFAULT_MB;
}

/**
 * Tope (ms) del pedido que hace tests/e2e/global-setup.ts. Con E2E_DEV=1 es el primero que recibe esa ruta de API
 * en un `next dev` frío, que la compila antes de contestar: en una máquina chica pasa de los 30 s que Playwright
 * da por defecto y la corrida se cortaba antes del primer test. CI corre `next start` y queda en 30 s.
 */
export const GLOBAL_SETUP_TIMEOUT_MS = 30_000;
export const GLOBAL_SETUP_DEV_TIMEOUT_MS = 180_000;

export function globalSetupTimeoutMs(env: Record<string, string | undefined>): number {
  return env.E2E_DEV === '1' && !env.CI ? GLOBAL_SETUP_DEV_TIMEOUT_MS : GLOBAL_SETUP_TIMEOUT_MS;
}
