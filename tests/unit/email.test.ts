import { afterEach, describe, expect, it, vi } from 'vitest';
import { emailAccepted, emailContentKey, sendEmail } from '@/lib/email';

const msg = { to: 'a@b.com', subject: 's', text: 't' };

describe('sendEmail', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('sin RESEND_API_KEY loguea en consola y devuelve ok', async () => {
    vi.stubEnv('RESEND_API_KEY', '');
    vi.spyOn(console, 'log').mockImplementation(() => {});
    const res = await sendEmail(msg);
    expect(res).toMatchObject({ ok: true, provider: 'console' });
  });

  it('si Resend falla devuelve ok:false (para reintentar)', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ message: 'boom' }), { status: 500 })));
    const res = await sendEmail(msg);
    expect(res).toMatchObject({ ok: false, provider: 'resend', error: 'boom' });
  });

  it('si Resend responde bien devuelve el id', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ id: 'em_1' }), { status: 200 })));
    const res = await sendEmail(msg);
    expect(res).toMatchObject({ ok: true, provider: 'resend', id: 'em_1' });
  });

  it('si Resend no contesta, corta a tiempo y devuelve un error que se puede reintentar', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let signal: AbortSignal | undefined;
    // Un fetch colgado: solo termina si lo cortan.
    vi.stubGlobal(
      'fetch',
      vi.fn(
        (_url: string, init: RequestInit) =>
          new Promise((_resolve, reject) => {
            signal = init.signal ?? undefined;
            signal?.addEventListener('abort', () => reject(new DOMException('aborted', 'AbortError')));
          }),
      ),
    );
    const started = Date.now();
    const res = await sendEmail({ ...msg, timeoutMs: 50 });
    expect(Date.now() - started).toBeLessThan(2000);
    expect(signal?.aborted).toBe(true);
    expect(res).toMatchObject({ ok: false, provider: 'resend', code: 'timeout', retryable: true });
  });

  it('también corta si se cuelga leyendo la respuesta; si Resend ya lo aceptó, salió', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (_url: string, init: RequestInit) => {
        const body = new ReadableStream({
          start(c) {
            init.signal?.addEventListener('abort', () => c.error(new DOMException('aborted', 'AbortError')));
          },
        });
        return new Response(body, { status: 200 });
      }),
    );
    const res = await sendEmail({ ...msg, timeoutMs: 50 });
    expect(res).toMatchObject({ ok: true, provider: 'resend' });
  });

  it('dice por qué no salió: clave en uso, clave con otro contenido, límite, rechazo, error de Resend o de red', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const reply = (status: number, name: string) =>
      vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ name, message: name }), { status, headers: status === 429 ? { 'retry-after': '2' } : {} })));
    reply(409, 'concurrent_idempotent_requests');
    expect(await sendEmail({ ...msg, idempotencyKey: 'k1' })).toMatchObject({ ok: false, status: 409, code: 'idempotency_in_progress', retryable: true });
    reply(409, 'invalid_idempotent_request');
    expect(await sendEmail({ ...msg, idempotencyKey: 'k1' })).toMatchObject({ ok: false, status: 409, code: 'idempotency_conflict', retryable: false });
    // Un 409 sin nombre (no se pudo leer): en curso, se reintenta.
    reply(409, '');
    expect(await sendEmail({ ...msg, idempotencyKey: 'k1' })).toMatchObject({ ok: false, code: 'idempotency_in_progress', retryable: true });
    reply(429, 'rate_limit_exceeded');
    expect(await sendEmail(msg)).toMatchObject({ ok: false, code: 'rate_limited', retryable: true, retryAfter: 2 });
    reply(422, 'validation_error');
    expect(await sendEmail(msg)).toMatchObject({ ok: false, code: 'rejected', retryable: false });
    reply(503, 'application_error');
    expect(await sendEmail(msg)).toMatchObject({ ok: false, code: 'provider', retryable: true });
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('fetch failed'))));
    expect(await sendEmail(msg)).toMatchObject({ ok: false, code: 'network', retryable: true });
  });

  it('emailAccepted: salió, o la clave ya la tiene Resend con otro contenido; emailContentKey: misma clave para el mismo email', () => {
    expect(emailAccepted({ ok: true })).toBe(true);
    expect(emailAccepted({ ok: false, code: 'idempotency_conflict' })).toBe(true);
    for (const code of ['idempotency_in_progress', 'timeout', 'network', 'rate_limited', 'rejected', 'provider'] as const) expect(emailAccepted({ ok: false, code })).toBe(false);
    const m = { to: 'a@b.com', subject: 's', text: 't', html: '<p>t</p>' };
    const k = emailContentKey('digest', ['u1', '2027-01-01'], m);
    expect(k).toMatch(/^digest\/[\w-]{22}\/[\w-]{22}$/);
    expect(k.length).toBeLessThanOrEqual(256);
    expect(emailContentKey('digest', ['u1', '2027-01-01'], { ...m })).toBe(k);
    expect(emailContentKey('digest', ['u1', '2027-01-01'], { ...m, text: 't2' })).not.toBe(k);
    expect(emailContentKey('digest', ['u2', '2027-01-01'], m)).not.toBe(k);
    // El remitente es parte del email: otro remitente, otra clave (Resend no lo confunde con el anterior). Sin remitente
    // cuenta el mismo que usa sendEmail por defecto.
    expect(emailContentKey('digest', ['u1', '2027-01-01'], { ...m, from: 'zerosoft <notifications@zerosoft.ai>' })).not.toBe(k);
    expect(emailContentKey('digest', ['u1', '2027-01-01'], { ...m, from: 'zerosoft <notifications@mail.example>' })).not.toBe(
      emailContentKey('digest', ['u1', '2027-01-01'], { ...m, from: 'zerosoft <notifications@zerosoft.ai>' }),
    );
    vi.stubEnv('EMAIL_FROM', 'Other <other@mail.example>');
    expect(emailContentKey('digest', ['u1', '2027-01-01'], m)).not.toBe(k);
    vi.unstubAllEnvs();
    expect(emailContentKey('digest', ['u1', '2027-01-01'], m)).toBe(k);
    // Lo que se pasa no queda a la vista en la clave (ni ids ni direcciones).
    expect(k).not.toContain('u1');
    expect(k).not.toContain('a@b.com');
  });

  it('manda la clave de idempotencia y la señal para cortar', async () => {
    vi.stubEnv('RESEND_API_KEY', 'k');
    const fetchMock = vi.fn(async (_url: string, _init: RequestInit) => new Response(JSON.stringify({ id: 'em_2' }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);
    await sendEmail({ ...msg, idempotencyKey: 'brief/u1/2027-01-01' });
    const init = fetchMock.mock.calls[0][1];
    expect((init.headers as Record<string, string>)['Idempotency-Key']).toBe('brief/u1/2027-01-01');
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });
});
