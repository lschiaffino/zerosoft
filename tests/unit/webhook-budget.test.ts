import { afterEach, describe, expect, it, vi } from 'vitest';
import { withinBudget } from '@/lib/webhook-budget';

describe('withinBudget', () => {
  afterEach(() => vi.useRealTimers());

  it('devuelve el resultado cuando el trabajo termina a tiempo', async () => {
    await expect(withinBudget(Promise.resolve(7), 'test', 50)).resolves.toEqual({ done: true, value: 7 });
  });

  it('propaga el error si el trabajo falla antes del tope (sigue el 500 y el reintento)', async () => {
    await expect(withinBudget(Promise.reject(new Error('base')), 'test', 50)).rejects.toThrow('base');
  });

  it('pasado el tope contesta enseguida y el trabajo sigue sin errores sueltos', async () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let finish!: (v: number) => void;
    const work = new Promise<number>((r) => (finish = r));
    const p = withinBudget(work, 'test', 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toEqual({ done: false });
    finish(1);
    await vi.runAllTimersAsync();
    expect(warn).toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });

  it('un fallo después del tope queda en el log, no como rechazo sin atrapar', async () => {
    vi.useFakeTimers();
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    let fail!: (e: Error) => void;
    const work = new Promise<number>((_, rej) => (fail = rej));
    const p = withinBudget(work, 'test', 1000);
    await vi.advanceTimersByTimeAsync(1000);
    await expect(p).resolves.toEqual({ done: false });
    fail(new Error('tarde'));
    await vi.runAllTimersAsync();
    expect(error).toHaveBeenCalled();
    vi.restoreAllMocks();
  });
});
