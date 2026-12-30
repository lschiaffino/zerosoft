import { describe, expect, it } from 'vitest';
import { parseAmount, parseAmountLocal } from '@/lib/books-money';
import { parseCsvStatement } from '@/lib/books-bank';

// Extractos y planillas pegan el símbolo o el código de la moneda al importe,
// a veces detrás del signo: "R$ 1.500,00", "-$1.500,00", "US$ 10.50".
describe('Books: importes con símbolo o código de moneda', () => {
  it('parseAmountLocal acepta el símbolo antes, después y detrás del signo', () => {
    expect(parseAmountLocal('R$ 1.500,00', 'BRL')).toBe(150000);
    expect(parseAmountLocal('-R$ 1.500,00', 'BRL')).toBe(-150000);
    expect(parseAmountLocal('R$ -1.500,00', 'BRL')).toBe(-150000);
    expect(parseAmountLocal('-$1.500,00', 'ARS')).toBe(-150000);
    expect(parseAmountLocal('($1.500,00)', 'ARS')).toBe(-150000);
    expect(parseAmountLocal('US$ 10.50', 'USD')).toBe(1050);
    expect(parseAmountLocal('U$S 10,50', 'USD')).toBe(1050);
    expect(parseAmountLocal('€ 12,50', 'EUR')).toBe(1250);
    expect(parseAmountLocal('12,50 €', 'EUR')).toBe(1250);
    expect(parseAmountLocal('ARS 1.500', 'ARS')).toBe(150000);
    expect(parseAmountLocal('S/ 25.90', 'PEN')).toBe(2590);
    expect(parseAmountLocal('Bs. 1.500,50', 'BOB')).toBe(150050);
  });

  it('parseAmount también', () => {
    expect(parseAmount('-$10.50', 'USD')).toBe(-1050);
    expect(parseAmount('US$ 10.50', 'USD')).toBe(1050);
    expect(parseAmount('R$ 1.234,56', 'BRL')).toBe(123456);
    expect(parseAmount('USD 99.99', 'USD')).toBe(9999);
  });

  it('lo que ya andaba sigue igual y el texto que no es número sigue en null', () => {
    expect(parseAmountLocal('$1.500,00', 'ARS')).toBe(150000);
    expect(parseAmountLocal('1.500,00 ARS', 'ARS')).toBe(150000);
    expect(parseAmountLocal('-1.500', 'ARS')).toBe(-150000);
    expect(parseAmount('(1,234.56)', 'USD')).toBe(-123456);
    expect(parseAmountLocal('R$', 'BRL')).toBeNull();
    expect(parseAmountLocal('abc', 'BRL')).toBeNull();
    expect(parseAmount('$$10', 'USD')).toBeNull();
    expect(parseAmount('--10', 'USD')).toBeNull();
  });

  it('un extracto en reales con R$ importa todas las filas', () => {
    const csv = 'data;descrição;valor\n01/03/2026;Tarifa;-R$ 15,90\n02/03/2026;Pix recebido;R$ 1.234,56\n';
    const { txns, errors } = parseCsvStatement(csv, 'BRL');
    expect(errors).toEqual([]);
    expect(txns.map((t) => t.amount)).toEqual([-1590, 123456]);
  });
});
