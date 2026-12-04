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

describe('PUT /api/profile/look: límite', () => {
  const env = { ...process.env };
  beforeEach(() => {
    limited.mockClear();
    delete process.env.DEMO_MODE;
    delete process.env.VERCEL;
    delete process.env.VERCEL_ENV;
  });
  afterEach(() => {
    process.env = { ...env };
  });

  it('una persona que pasó el límite recibe 429', async () => {
    const res = await put();
    expect(res.status).toBe(429);
    expect(limited).toHaveBeenCalledWith('look:usr_test', 60, 600);
  });

  it('en el servidor de los e2e (DEMO_MODE, todos el mismo usuario) no se cuenta', async () => {
    process.env.DEMO_MODE = 'true';
    const res = await put();
    expect(res.status).toBe(200);
    expect(limited).not.toHaveBeenCalled();
  });

  it('un deploy de demo en Vercel sigue limitado', async () => {
    process.env.DEMO_MODE = 'true';
    process.env.VERCEL = '1';
    const res = await put();
    expect(res.status).toBe(429);
  });
});
