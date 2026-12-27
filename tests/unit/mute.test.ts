import { describe, expect, it } from 'vitest';
import { MUTE_ALWAYS, isMutedForever, muteUntil, parseMuteUntil } from '@/lib/mute';

const NOW = Date.parse('2026-12-18T18:00:00.000Z');
const HOUR = 3_600_000;

describe('silenciar por un rato (lib/mute.ts)', () => {
  it('8 horas, 1 semana o siempre, como WhatsApp', () => {
    expect(muteUntil('8h', NOW)).toBe(new Date(NOW + 8 * HOUR).toISOString());
    expect(muteUntil('week', NOW)).toBe(new Date(NOW + 7 * 24 * HOUR).toISOString());
    expect(muteUntil('always', NOW)).toBe(MUTE_ALWAYS);
  });

  it('"siempre" no se muestra como "hasta <fecha>"', () => {
    expect(isMutedForever(MUTE_ALWAYS)).toBe(true);
    expect(isMutedForever(muteUntil('week'))).toBe(false);
    expect(isMutedForever(null)).toBe(false);
    expect(isMutedForever('basura')).toBe(false);
  });

  it('de la API: siempre, o una fecha futura de hasta un año', () => {
    expect(parseMuteUntil(MUTE_ALWAYS, NOW)).toBe(MUTE_ALWAYS);
    expect(parseMuteUntil(new Date(NOW + 8 * HOUR).toISOString(), NOW)).toBe(new Date(NOW + 8 * HOUR).toISOString());
    expect(parseMuteUntil(new Date(NOW - HOUR).toISOString(), NOW)).toBeNull();
    expect(parseMuteUntil(new Date(NOW + 400 * 24 * HOUR).toISOString(), NOW)).toBeNull();
    expect(parseMuteUntil('mañana', NOW)).toBeNull();
    expect(parseMuteUntil(123, NOW)).toBeNull();
  });
});
