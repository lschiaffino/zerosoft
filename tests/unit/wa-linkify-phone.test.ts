import { describe, expect, it } from 'vitest';
import { linkify, phoneParts } from '@/components/groups/wa/format';

/** Teléfonos escritos en un mensaje, marcados como en WhatsApp (components/groups/wa/PhoneLink.tsx). Números inventados. */
describe('phoneParts', () => {
  it('marca un número internacional con espacios y guiones, sin el punto final', () => {
    expect(phoneParts('Llamame al +54 9 11 5555-0000.')).toEqual([{ text: 'Llamame al ' }, { text: '+54 9 11 5555-0000', phone: '5491155550000' }, { text: '.' }]);
  });

  it('marca un número local de 10 dígitos y uno con paréntesis', () => {
    expect(phoneParts('mi cel 11 5555 0000 dale')[1]).toEqual({ text: '11 5555 0000', phone: '1155550000' });
    expect(phoneParts('+1 (555) 010-0199')).toEqual([{ text: '+1 (555) 010-0199', phone: '15550100199' }]);
  });

  it('no toma fechas, horas, importes, códigos pegados a letras ni menciones', () => {
    for (const s of ['hoy 2026-12-24 a las 10:30', 'total 1.234.567.890', 'pedido AB1234567890', 'hola @5491155550000', 'son 12345678', 'id_1234567890'])
      expect(phoneParts(s).every((p) => !p.phone), s).toBe(true);
  });

  it('no toma un CUIT, un CPF, un número de factura ni un pedido con "#", y el teléfono de al lado sí', () => {
    for (const s of ['CUIT 20-12345678-9', 'CUIL: 27-87654321-3.', 'CPF 123.456.789-09', 'Factura A 0003-00012345', 'FC 00012-00000456', 'pedido #1234567890'])
      expect(phoneParts(s).every((p) => !p.phone), s).toBe(true);
    expect(phoneParts('CUIT 20-12345678-9, cel 11 5555-0000').filter((p) => p.phone)).toEqual([{ text: '11 5555-0000', phone: '1155550000' }]);
  });

  it('un teléfono con guiones sigue siendo un teléfono', () => {
    for (const [s, d] of [
      ['11-5555-0000', '1155550000'],
      ['011-4567-8901', '01145678901'],
      ['+55 11 91234-5678', '5511912345678'],
      ['(11) 91234-5678', '11912345678'],
    ])
      expect(phoneParts(s).find((p) => p.phone)?.phone, s).toBe(d);
  });

  it('no junta dos números separados por un salto de línea ni pasa de 15 dígitos', () => {
    const parts = phoneParts('+5491155550000\n+5491155550001');
    expect(parts.filter((p) => p.phone).map((p) => p.phone)).toEqual(['5491155550000', '5491155550001']);
    expect(phoneParts('+1234567890123456789').every((p) => !p.phone)).toBe(true);
  });
});

describe('linkify con teléfonos', () => {
  it('un link con dígitos sigue siendo un link, y el teléfono de al lado se marca', () => {
    const parts = linkify('mirá https://example.com/5491155550000 o llamá al +54 9 11 5555-0000');
    expect(parts[1]).toEqual({ text: 'https://example.com/5491155550000', href: 'https://example.com/5491155550000' });
    expect(parts[3]).toEqual({ text: '+54 9 11 5555-0000', phone: '5491155550000' });
  });

  it('un mail sigue siendo un mail', () => {
    expect(linkify('ana@example.com')).toEqual([{ text: 'ana@example.com', href: 'mailto:ana@example.com' }]);
  });
});
