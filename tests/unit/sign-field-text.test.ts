import { describe, expect, it } from 'vitest';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { FIELD_FONT_MAX_PT, FIELD_FONT_MIN_PT, fieldFontSize } from '@/lib/sign/field-text';

/**
 * Letra de los campos de texto de Sign: la misma función decide el tamaño en el
 * PDF firmado y en la página de firma, así la fecha que ve el firmante en un
 * teléfono entra en su campo igual que en el documento.
 */
describe('Sign: tamaño de letra de los campos de texto', () => {
  // Ancho fijo por carácter: medio tamaño por letra.
  const mono = (text: string, size: number) => text.length * size * 0.5;

  it('arranca en el 70 % del alto, entre 5 y 12 pt', () => {
    expect(fieldFontSize('', 200, 10, mono)).toBe(7);
    expect(fieldFontSize('', 200, 40, mono)).toBe(FIELD_FONT_MAX_PT);
    expect(fieldFontSize('', 200, 2, mono)).toBe(FIELD_FONT_MIN_PT);
  });

  it('achica de a medio punto hasta que el texto entra en el ancho, con 2 pt de margen', () => {
    // 10 letras a 12 pt miden 60: en 62 entra justo.
    expect(fieldFontSize('abcdefghij', 62, 40, mono)).toBe(12);
    // En 52 baja hasta 10 pt (10 × 10 × 0,5 = 50 ≤ 50).
    expect(fieldFontSize('abcdefghij', 52, 40, mono)).toBe(10);
  });

  it('no baja de 5 pt aunque el texto no entre', () => {
    expect(fieldFontSize('a'.repeat(200), 20, 40, mono)).toBe(FIELD_FONT_MIN_PT);
  });

  it('con la Helvetica del PDF, una fecha larga entra en un campo angosto', async () => {
    const font = await (await PDFDocument.create()).embedFont(StandardFonts.Helvetica);
    const widthAt = (s: string, at: number) => font.widthOfTextAtSize(s, at);
    const text = 'December 20, 2026';
    // Un campo del 12 % de una página carta (612 pt) y 5 % de alto (792 pt).
    const size = fieldFontSize(text, 0.12 * 612, 0.05 * 792, widthAt);
    expect(size).toBeLessThan(FIELD_FONT_MAX_PT);
    expect(widthAt(text, size)).toBeLessThanOrEqual(0.12 * 612 - 2);
  });
});
