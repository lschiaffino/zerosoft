import { describe, expect, it } from 'vitest';
import { parseDuration } from '@/lib/time/types';

describe('parseDuration: more ways to write a duration', () => {
  it('takes minutes right after the hours without an "m"', () => {
    expect(parseDuration('1h30')).toBe(90);
    expect(parseDuration('1h 30')).toBe(90);
    expect(parseDuration('2h05')).toBe(125);
  });

  it('takes a decimal without the leading zero', () => {
    expect(parseDuration('.5')).toBe(30);
    expect(parseDuration(',25')).toBe(15);
    expect(parseDuration('.5h')).toBe(30);
  });

  it('takes spelled-out units in English, Spanish and Portuguese', () => {
    expect(parseDuration('1 hr')).toBe(60);
    expect(parseDuration('2 hrs')).toBe(120);
    expect(parseDuration('2hs')).toBe(120);
    expect(parseDuration('1.5 hours')).toBe(90);
    expect(parseDuration('1 hora')).toBe(60);
    expect(parseDuration('2 horas 15 minutos')).toBe(135);
    expect(parseDuration('30 min')).toBe(30);
    expect(parseDuration('45 mins')).toBe(45);
    expect(parseDuration('10 minutes')).toBe(10);
    expect(parseDuration('1 h 30 min')).toBe(90);
  });

  it('keeps rejecting what is not a duration', () => {
    expect(parseDuration('1h30h')).toBeNull();
    expect(parseDuration('h')).toBeNull();
    expect(parseDuration('.')).toBeNull();
    expect(parseDuration('1h 75')).toBeNull();
    expect(parseDuration('25 horas')).toBeNull();
    expect(parseDuration('1 day')).toBeNull();
    expect(parseDuration('30 seconds')).toBeNull();
  });
});
