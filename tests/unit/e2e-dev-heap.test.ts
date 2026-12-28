import { afterEach, describe, expect, it, vi } from 'vitest';
import { E2E_DEV_HEAP_DEFAULT_MB, e2eDevHeapMb, globalSetupTimeoutMs } from '../e2e/dev-heap';

describe('tope de memoria de next dev en el e2e (E2E_DEV_HEAP_MB)', () => {
  it('sin la variable queda el default de 3072', () => {
    expect(E2E_DEV_HEAP_DEFAULT_MB).toBe(3072);
    expect(e2eDevHeapMb(undefined)).toBe(3072);
    expect(e2eDevHeapMb('')).toBe(3072);
    expect(e2eDevHeapMb('  ')).toBe(3072);
  });

  it('toma un entero razonable', () => {
    expect(e2eDevHeapMb('5120')).toBe(5120);
    expect(e2eDevHeapMb(' 4096 ')).toBe(4096);
    expect(e2eDevHeapMb('1024')).toBe(1024);
    expect(e2eDevHeapMb('16384')).toBe(16384);
  });

  it('ignora lo que no es un número razonable', () => {
    for (const raw of ['abc', '5120MB', '5e3', '-4096', '4096.5', '0', '512', '16385', '999999', '0x1400']) {
      expect(e2eDevHeapMb(raw), raw).toBe(3072);
    }
  });
});

describe('tope del pedido de global-setup', () => {
  it('con E2E_DEV=1 fuera de CI espera 180 s: next dev compila la ruta la primera vez', () => {
    expect(globalSetupTimeoutMs({ E2E_DEV: '1' })).toBe(180_000);
  });

  it('CI y la corrida local sin E2E_DEV quedan en los 30 s de siempre', () => {
    expect(globalSetupTimeoutMs({})).toBe(30_000);
    expect(globalSetupTimeoutMs({ CI: '1' })).toBe(30_000);
    expect(globalSetupTimeoutMs({ E2E_DEV: '1', CI: '1' })).toBe(30_000);
    expect(globalSetupTimeoutMs({ E2E_DEV: 'true' })).toBe(30_000);
  });
});

describe('playwright.config.ts pasa el tope al next dev', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  async function serverEnv(env: Record<string, string | undefined>) {
    vi.resetModules();
    vi.stubEnv('CI', undefined);
    vi.stubEnv('E2E_DB_FILE', 'unused.db');
    vi.stubEnv('E2E_MAIL_FILE', 'unused.jsonl');
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
    const config = (await import('../../playwright.config')).default;
    const webServer = Array.isArray(config.webServer) ? config.webServer[0] : config.webServer;
    return webServer?.env ?? {};
  }

  it('con E2E_DEV usa E2E_DEV_HEAP_MB, o 3072 si falta o no sirve', async () => {
    expect((await serverEnv({ E2E_DEV: '1', E2E_DEV_HEAP_MB: undefined })).NODE_OPTIONS).toBe('--max-old-space-size=3072');
    expect((await serverEnv({ E2E_DEV: '1', E2E_DEV_HEAP_MB: '5120' })).NODE_OPTIONS).toBe('--max-old-space-size=5120');
    expect((await serverEnv({ E2E_DEV: '1', E2E_DEV_HEAP_MB: 'mucho' })).NODE_OPTIONS).toBe('--max-old-space-size=3072');
  });

  it('en CI (next start) no fija tope aunque esté la variable', async () => {
    const env = await serverEnv({ E2E_DEV: '1', E2E_DEV_HEAP_MB: '5120', CI: '1' });
    expect(env.NODE_OPTIONS).toBeUndefined();
  });
});
