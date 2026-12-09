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
