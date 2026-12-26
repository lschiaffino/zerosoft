import { describe, expect, it } from 'vitest';
import { isGenericLineName, lineLabel, lineLabelText, lineTail } from '@/lib/line-label';

const words = { unnamed: 'Línea nueva', unconnected: 'Sin conectar' };

describe('isGenericLineName', () => {
  it('treats the names lines got by default as no name', () => {
    for (const n of ['WhatsApp', 'whatsapp', ' WhatsApp ', 'WhatsApp Cloud API', 'WAHA', 'Evolution API', 'Demo number']) {
      expect(isGenericLineName(n)).toBe(true);
    }
  });

  it('keeps names someone chose', () => {
    expect(isGenericLineName('Lauta')).toBe(false);
    expect(isGenericLineName('WhatsApp ventas')).toBe(false);
  });
});

describe('lineTail', () => {
  it('shows the last four digits', () => {
    expect(lineTail('5491155551510')).toBe('···1510');
    expect(lineTail('+54 9 11 5555-3736')).toBe('···3736');
    expect(lineTail('5491155551510@s.whatsapp.net')).toBe('···1510');
  });
  it('is empty without a phone', () => {
    expect(lineTail('')).toBe('');
    expect(lineTail(null)).toBe('');
  });
});

describe('lineLabel', () => {
  it('own name plus the last digits', () => {
    expect(lineLabel({ name: 'Lauta', phone: '5491155553736', status: 'connected' })).toEqual({ name: 'Lauta', tail: '···3736', unconnected: false });
    expect(lineLabelText({ name: 'Lauta', phone: '5491155553736', status: 'connected' }, words)).toBe('Lauta ···3736');
  });

  it('never shows the bare word WhatsApp: the formatted phone instead', () => {
    const l = lineLabel({ name: 'WhatsApp', phone: '5491155551510', status: 'connected' });
    expect(l).toEqual({ name: '+54 9 11 5555-1510', tail: '', unconnected: false });
    expect(lineLabelText({ name: 'WhatsApp', phone: '5491155551510' }, words)).toBe('+54 9 11 5555-1510');
    expect(lineLabelText({ name: '', phone: '14155550132' })).toBe('+1 415 555 0132');
  });

  it('a line without a phone yet is marked as not connected', () => {
    expect(lineLabel({ name: 'manu', phone: '', status: 'qr' })).toEqual({ name: 'manu', tail: '', unconnected: true });
    expect(lineLabelText({ name: 'manu', phone: '', status: 'pending' }, words)).toBe('manu · Sin conectar');
    expect(lineLabelText({ name: 'WhatsApp', phone: '', status: 'pending' }, words)).toBe('Línea nueva · Sin conectar');
    expect(lineLabelText({ name: 'manu', phone: '' }, words)).toBe('manu · Sin conectar');
  });

  it('a connected line without a phone has no status word', () => {
    expect(lineLabelText({ name: 'manu', phone: '', status: 'connected' }, words)).toBe('manu');
  });

  it('keeps the number when the line dropped', () => {
    expect(lineLabelText({ name: 'Andrea', phone: '5491155556611', status: 'disconnected' }, words)).toBe('Andrea ···6611');
  });

  it('without words, a line with nothing to show is empty', () => {
    expect(lineLabelText({ name: 'WhatsApp', phone: '' })).toBe('');
  });

  it('masks phones for viewers who do not see them', () => {
    expect(lineLabelText({ name: 'WhatsApp', phone: '5491155551510' }, words, { mask: true })).toBe('+54 ••• 10');
    expect(lineLabelText({ name: 'Lauta', phone: '5491155553736' }, words, { mask: true })).toBe('Lauta');
    expect(lineLabelText({ name: 'Ventas +54 9 11 5555 1234', phone: '5491155553736' }, words, { mask: true })).toBe('Ventas +54 ••• 34');
  });
});
