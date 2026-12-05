import { describe, expect, it } from 'vitest';
import { KEEPALIVE_MAX_BYTES, unloadSaveRequest } from '@/lib/notes-unload-save';

const patch = { title: 'Plan', content: [{ id: 'b1', type: 'paragraph', content: 'hola' }] };

describe('unloadSaveRequest', () => {
  it('manda la base conocida para no pisar un cambio de otro dispositivo', () => {
    const r = unloadSaveRequest({ patch, base: '2026-12-05T10:00:00.000Z', inFlight: false });
    expect(JSON.parse(r.body)).toEqual({ ...patch, base_updated_at: '2026-12-05T10:00:00.000Z' });
    expect(r.keepalive).toBe(true);
  });

  it('sin base cuando hay un guardado propio en vuelo (chocaría contra él)', () => {
    const r = unloadSaveRequest({ patch, base: '2026-12-05T10:00:00.000Z', inFlight: true });
    expect(JSON.parse(r.body)).toEqual(patch);
  });

  it('sin base conocida manda solo el cambio', () => {
    expect(JSON.parse(unloadSaveRequest({ patch, base: undefined, inFlight: false }).body)).toEqual(patch);
  });

  it('sin keepalive cuando el cuerpo pasa el tope del navegador', () => {
    const big = { title: 'x', content: [{ id: 'b', type: 'paragraph', content: 'ñ'.repeat(KEEPALIVE_MAX_BYTES / 2) }] };
    expect(unloadSaveRequest({ patch: big, base: undefined, inFlight: false }).keepalive).toBe(false);
  });
});
