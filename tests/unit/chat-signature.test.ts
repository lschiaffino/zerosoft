/** Firma de los mensajes de WhatsApp (Inbox y Lines): "*Ana:*" en la primera línea de lo que manda la persona. */
import { describe, expect, it } from 'vitest';
import { cleanDisplay, cleanSignatureName, DEFAULT_DISPLAY, defaultSignatureName, isDefaultDisplay, patchDisplay, signBody, signatureOf } from '@/lib/chat-display';

describe('firma de los mensajes', () => {
  it('apagada por defecto, sin nombre', () => {
    expect(DEFAULT_DISPLAY.signature).toBe('off');
    expect(DEFAULT_DISPLAY.signatureName).toBe('');
    expect(signatureOf(DEFAULT_DISPLAY)).toBe('');
    expect(isDefaultDisplay(cleanDisplay(''))).toBe(true);
  });

  it('solo acepta on u off y limpia el nombre', () => {
    const d = patchDisplay(DEFAULT_DISPLAY, { signature: 'on', signatureName: '  *Ana*\n  _María_ ~x~ `y` ' });
    expect(d.signature).toBe('on');
    expect(d.signatureName).toBe('Ana María x y');
    // Lo que no es válido vuelve al valor por defecto, como el resto de las opciones.
    expect(patchDisplay(d, { signature: 'maybe' }).signature).toBe('off');
    expect(patchDisplay(d, { signatureName: 42 }).signatureName).toBe('');
    expect(isDefaultDisplay(d)).toBe(false);
  });

  it('el nombre tiene un tope de 40 caracteres (sin cortar un emoji)', () => {
    expect(cleanSignatureName('a'.repeat(60))).toHaveLength(40);
    const emoji = cleanSignatureName(`${'b'.repeat(39)}😀😀`);
    expect(Array.from(emoji)).toHaveLength(40);
    expect(emoji.endsWith('😀')).toBe(true);
  });

  it('el nombre por defecto es el primer nombre, o lo que va antes de la @', () => {
    expect(defaultSignatureName('Sofía Gutiérrez', 'x@example.com')).toBe('Sofía');
    expect(defaultSignatureName('  ', 'bruno.t@example.com')).toBe('bruno.t');
    expect(defaultSignatureName(null, null)).toBe('');
  });

  it('firma con el nombre en negrita arriba, una sola vez', () => {
    expect(signBody('Hola, ¿cómo va?', 'Ana')).toBe('*Ana:*\nHola, ¿cómo va?');
    expect(signBody(signBody('Hola', 'Ana'), 'Ana')).toBe('*Ana:*\nHola');
    // Sin firma o sin texto, nada cambia (un archivo sin pie sale sin pie).
    expect(signBody('Hola', '')).toBe('Hola');
    expect(signBody('', 'Ana')).toBe('');
    expect(signBody('   ', 'Ana')).toBe('   ');
    // Otro nombre arriba (alguien que escribe "*Bruno:*" a mano) no cuenta como firmado.
    expect(signBody('*Bruno:*\nHola', 'Ana')).toBe('*Ana:*\n*Bruno:*\nHola');
  });

  it('signatureOf: solo con la firma prendida', () => {
    expect(signatureOf({ signature: 'on', signatureName: 'Ana' })).toBe('Ana');
    expect(signatureOf({ signature: 'off', signatureName: 'Ana' })).toBe('');
    expect(signatureOf({ signature: 'on', signatureName: '' })).toBe('');
  });
});
