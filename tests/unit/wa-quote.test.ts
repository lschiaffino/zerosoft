import { describe, expect, it } from 'vitest';
import { quoteHasThumb, quoteKind, quoteName } from '@/lib/wa-quote';

describe('cita de WhatsApp (lib/wa-quote.ts)', () => {
  it('dice qué es el mensaje citado en el orden de su burbuja', () => {
    expect(quoteKind({ mediaType: 'image' })).toBe('image');
    expect(quoteKind({ mediaType: 'audio', ptt: true })).toBe('voice');
    expect(quoteKind({ mediaType: 'voice' })).toBe('voice');
    expect(quoteKind({ mediaType: 'audio' })).toBe('audio');
    expect(quoteKind({ mediaType: 'video', animated: true })).toBe('gif');
    expect(quoteKind({ mediaType: 'sticker' })).toBe('sticker');
    expect(quoteKind({ poll: { question: '¿A qué hora?' } })).toBe('poll');
    expect(quoteKind({ location: { name: 'Plaza' } })).toBe('location');
    expect(quoteKind({ contacts: [{ name: 'Eva' }] })).toBe('contact');
    expect(quoteKind({ contacts: [] })).toBe('');
    expect(quoteKind({ mediaType: '' })).toBe('');
    expect(quoteKind({ mediaType: 'application/pdf' })).toBe('');
    // La encuesta manda aunque traiga otro tipo.
    expect(quoteKind({ mediaType: 'document', poll: { question: 'x' } })).toBe('poll');
  });

  it('nombra lo que no tiene texto: pregunta, lugar o contacto', () => {
    expect(quoteName({ poll: { question: ' ¿A qué hora? ' } })).toBe('¿A qué hora?');
    expect(quoteName({ location: { name: 'Plaza de prueba', address: 'Av. Inventada 123' } })).toBe('Plaza de prueba');
    expect(quoteName({ location: { address: 'Av. Inventada 123' } })).toBe('Av. Inventada 123');
    expect(quoteName({ location: {} })).toBe('');
    expect(quoteName({ contacts: [{ name: 'Eva Prueba' }] })).toBe('Eva Prueba');
    expect(quoteName({ contacts: [{ name: 'Eva Prueba' }, { name: 'Fede Prueba' }, { name: 'Gabi' }] })).toBe('Eva Prueba +2');
    expect(quoteName({ mediaType: 'image' })).toBe('');
  });

  it('solo fotos, videos, GIF y stickers llevan miniatura', () => {
    expect(['image', 'video', 'gif', 'sticker'].every((k) => quoteHasThumb(k as never))).toBe(true);
    expect(['voice', 'audio', 'document', 'location', 'contact', 'poll', ''].some((k) => quoteHasThumb(k as never))).toBe(false);
  });
});
