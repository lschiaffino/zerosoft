import { describe, expect, it } from 'vitest';
import { previewKind, withoutPollMark } from '@/components/groups/wa/preview-kind';

describe('previewKind: el ícono de la fila de la lista, igual en Lines e Inbox', () => {
  it('usa el tipo que manda el servidor', () => {
    for (const k of ['image', 'video', 'voice', 'audio', 'document', 'sticker', 'location', 'contact', 'poll', 'event'] as const) {
      expect(previewKind(k, '')).toBe(k);
    }
    expect(previewKind('POLL', '')).toBe('poll');
  });

  it('un video que se reproduce solo es un GIF', () => {
    expect(previewKind('video', '[gif]')).toBe('gif');
    expect(previewKind('video', '[video]')).toBe('video');
  });

  it('sin tipo, sale del marcador guardado', () => {
    expect(previewKind(null, '[image]')).toBe('image');
    expect(previewKind('', '[file]')).toBe('document');
    expect(previewKind(undefined, '[location]')).toBe('location');
    expect(previewKind('', '[contact]')).toBe('contact');
    expect(previewKind('', '[gif]')).toBe('gif');
  });

  it('texto, avisos, llamadas y borrados no llevan ícono', () => {
    expect(previewKind('', 'hola')).toBe('');
    expect(previewKind('', '[call]')).toBe('');
    expect(previewKind('deleted', '[deleted]')).toBe('');
    expect(previewKind('system', 'x')).toBe('');
    expect(previewKind(null, null)).toBe('');
  });

  it('la pregunta de la encuesta sin la marca 📊', () => {
    expect(withoutPollMark('📊 ¿Mate o café?')).toBe('¿Mate o café?');
    expect(withoutPollMark('¿Mate o café?')).toBe('¿Mate o café?');
    expect(withoutPollMark('')).toBe('');
  });
});
