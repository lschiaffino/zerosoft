import { describe, expect, it } from 'vitest';
import { renderString } from '@/lib/flow-template';

const ctx = { trigger: { price: '19.995', qty: 3, name: 'ana MARÍA de-la cruz', text: 'Café con Leche, 2x!', long: 'abcdefghij', bad: 'soon' } };
const r = (e: string) => renderString(`{{${e}}}`, ctx);

describe('flow number and text filters', () => {
  it('does math and rounding', () => {
    expect(r('trigger.qty | multiply:2 | add:1')).toBe('7');
    expect(r('trigger.qty | divide:2')).toBe('1.5');
    expect(r('trigger.qty | divide:0')).toBe('3');
    expect(r('trigger.price | round:2')).toBe('20');
    expect(r('trigger.qty | subtract:5 | abs')).toBe('2');
    expect(r('trigger.price | floor')).toBe('19');
    expect(r('trigger.price | ceil')).toBe('20');
  });
  it('leaves non numbers alone', () => {
    expect(r('trigger.bad | add:1')).toBe('soon');
    expect(r('trigger.bad | currency:USD')).toBe('soon');
  });
  it('formats currency', () => {
    expect(r('trigger.qty | multiply:1000 | currency:USD')).toBe('$3,000.00');
    expect(r('trigger.qty | currency:XXXXX')).toBe('3');
  });
  it('transforms text', () => {
    expect(r('trigger.name | title')).toBe('Ana María De-La Cruz');
    expect(r('trigger.name | capitalize')).toBe('Ana maría de-la cruz');
    expect(r('trigger.long | truncate:5')).toBe('abcd…');
    expect(r('trigger.long | truncate:50')).toBe('abcdefghij');
    expect(r('trigger.text | slugify')).toBe('cafe-con-leche-2x');
  });
});
