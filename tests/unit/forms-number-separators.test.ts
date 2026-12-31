import { describe, expect, it } from 'vitest';
import { checkAnswer, checkResponse, cleanPartial, emptyDefinition, parseNumberAnswer } from '@/lib/forms/engine';
import { questionSchema, type FormDefinition, type Question } from '@/lib/forms/types';

const num = (extra: Record<string, unknown> = {}) => questionSchema.parse({ id: 'q_n', ref: 'budget', type: 'number', title: 'Budget', ...extra }) as Question;

describe('number answers with thousands separators', () => {
  it('reads both separators as thousands + decimal, in either order', () => {
    expect(parseNumberAnswer('1.500,50')).toBe(1500.5);
    expect(parseNumberAnswer('1,500.50')).toBe(1500.5);
    expect(parseNumberAnswer('1.234.567,8')).toBe(1234567.8);
    expect(parseNumberAnswer('-1,234,567.25')).toBe(-1234567.25);
  });

  it('reads a repeated separator as thousands', () => {
    expect(parseNumberAnswer('1.500.000')).toBe(1500000);
    expect(parseNumberAnswer('1,500,000')).toBe(1500000);
  });

  it('drops spaces and apostrophes between digit groups', () => {
    expect(parseNumberAnswer('1 500 000')).toBe(1500000);
    expect(parseNumberAnswer('1\u00a0500,25')).toBe(1500.25);
    expect(parseNumberAnswer("1'500")).toBe(1500);
  });

  it('reads one separator before three digits by the form language', () => {
    expect(parseNumberAnswer('1.500', 'es')).toBe(1500);
    expect(parseNumberAnswer('1.500', 'pt')).toBe(1500);
    expect(parseNumberAnswer('1.500', 'en')).toBe(1.5);
    expect(parseNumberAnswer('1,500', 'en')).toBe(1500);
    expect(parseNumberAnswer('1,500', 'es')).toBe(1.5);
    // Sin idioma, como antes: decimal.
    expect(parseNumberAnswer('1,500')).toBe(1.5);
    expect(parseNumberAnswer('1.500')).toBe(1.5);
  });

  it('keeps plain decimals as decimals', () => {
    expect(parseNumberAnswer('3,5', 'es')).toBe(3.5);
    expect(parseNumberAnswer('3.5', 'es')).toBe(3.5);
    expect(parseNumberAnswer('0.125', 'es')).toBe(0.125);
    expect(parseNumberAnswer('0,125', 'en')).toBe(0.125);
    expect(parseNumberAnswer('12.50', 'es')).toBe(12.5);
    expect(parseNumberAnswer('1234.567', 'es')).toBe(1234.567);
    expect(parseNumberAnswer('42')).toBe(42);
    expect(parseNumberAnswer('-7')).toBe(-7);
    expect(parseNumberAnswer('.5')).toBe(0.5);
  });

  it('rejects separators that do not group by three', () => {
    expect(parseNumberAnswer('1.50.0')).toBeNaN();
    expect(parseNumberAnswer('1,5,00')).toBeNaN();
    expect(parseNumberAnswer('12,34.5')).toBeNaN();
    expect(parseNumberAnswer('1.500,5.0')).toBeNaN();
    expect(parseNumberAnswer('abc')).toBeNaN();
  });

  it('checkAnswer stores the full amount and checks min/max on it', () => {
    expect(checkAnswer(num(), '1.500', 'es')).toEqual({ value: 1500 });
    expect(checkAnswer(num(), '1.500.000')).toEqual({ value: 1500000 });
    expect(checkAnswer(num({ min: 100 }), '1.500', 'es')).toEqual({ value: 1500 });
    expect(checkAnswer(num({ max: 1000 }), '1.500,00', 'es')).toEqual({ error: 'too_large' });
    expect(checkAnswer(num(), 1500)).toEqual({ value: 1500 });
  });

  it('checkResponse and cleanPartial use the language of the response', () => {
    const def: FormDefinition = { ...emptyDefinition('es'), questions: [num()] };
    expect(checkResponse(def, { q_n: '1.500' }, {}, 'es').answers).toEqual({ q_n: 1500 });
    expect(checkResponse(def, { q_n: '1,500' }, {}, 'en').answers).toEqual({ q_n: 1500 });
    expect(cleanPartial(def, { q_n: '2.000' }, 'pt')).toEqual({ q_n: 2000 });
  });
});
