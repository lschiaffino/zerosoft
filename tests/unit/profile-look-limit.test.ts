import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/**
 * El límite de cambios de aspecto (60 cada 10 minutos por persona) vale siempre, salvo en el servidor de los e2e,
 * donde todo request es el mismo usuario demo y el límite sería el de toda la suite. Nunca se saltea en Vercel.
 */
const limited = vi.fn(async () => ({ ok: false, remaining: 0, resetAt: Date.now() + 600_000 }));
vi.mock('@/lib/rate-limit', () => ({ rateLimit: limited }));
vi.mock('@/lib/look-server', () => ({ getUserLook: vi.fn(async () => 'current'), setUserLook: vi.fn(async () => {}) }));
vi.mock('@/lib/session', () => ({
  getCurrentUser: vi.fn(async () => ({ id: 'ws_test', realUserId: 'usr_test' })),
  realUserId: (u: { realUserId: string }) => u.realUserId,
}));

const put = async () => {
  const { PUT } = await import('@/app/api/profile/look/route');
  return PUT(new Request('http://localhost/api/profile/look', { method: 'PUT', body: JSON.stringify({ look: 'retro' }) }));
};

const KEYS = ['DEMO_MODE', 'DEMO_MODE_ALLOW_PRODUCTION', 'E2E_IDENTITY_COOKIE', 'VERCEL', 'VERCEL_ENV', 'CI', 'NODE_ENV'] as const;
const e2eServer = () => {
  process.env.DEMO_MODE = 'true';
  process.env.E2E_IDENTITY_COOKIE = '1';
};

describe('PUT /api/profile/look: límite', () => {
  const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
  // NODE_ENV es de solo lectura en los tipos de Node: se cambia por un env sin esos tipos.
  const env = process.env as Record<string, string | undefined>;
  beforeEach(() => {
    limited.mockClear();
    for (const k of KEYS) if (k !== 'NODE_ENV') delete env[k];
  });
  afterEach(() => {
    for (const k of KEYS) {
      if (saved[k] === undefined) delete env[k];
      else env[k] = saved[k];
    }
  });

  it('una persona que pasó el límite recibe 429', async () => {
    const res = await put();
    expect(res.status).toBe(429);
    expect(limited).toHaveBeenCalledWith('look:usr_test', 60, 600);
  });

  it('en el servidor de los e2e (DEMO_MODE, todos el mismo usuario) no se cuenta', async () => {
    e2eServer();
    const res = await put();
    expect(res.status).toBe(200);
    expect(limited).not.toHaveBeenCalled();
  });

  it('un deploy de demo en Vercel sigue limitado', async () => {
    e2eServer();
    process.env.VERCEL = '1';
    expect((await put()).status).toBe(429);
  });

  it('DEMO_MODE sin la identidad de prueba de Playwright sigue limitado', async () => {
    process.env.DEMO_MODE = 'true';
    expect((await put()).status).toBe(429);
  });

  it('un contenedor de producción con CI=true y DEMO_MODE (sin permitirlo en producción) sigue limitado', async () => {
    e2eServer();
    env.NODE_ENV = 'production';
    process.env.CI = 'true';
    expect((await put()).status).toBe(429);
  });

  it('CI sin DEMO_MODE sigue limitado', async () => {
    process.env.CI = 'true';
    expect((await put()).status).toBe(429);
  });
});
