import { describe, expect, it } from 'vitest';
import { previewOf } from '@/lib/inbox/types';

describe('Inbox previewOf: la vista previa de la lista', () => {
  it('un documento sin texto muestra su nombre, como WhatsApp Web y Lines', () => {
    expect(previewOf('', 'document', 'informe.pdf')).toBe('informe.pdf');
    expect(previewOf('', 'document', '  plan   2027.xlsx ')).toBe('plan 2027.xlsx');
  });

  it('con texto (el pie del documento), el texto', () => {
    expect(previewOf('Te paso esto', 'document', 'informe.pdf')).toBe('Te paso esto');
  });

  it('sin nombre, o media que no es documento, el marcador de siempre', () => {
    expect(previewOf('', 'document', '')).toBe('[document]');
    expect(previewOf('', 'document')).toBe('[document]');
    expect(previewOf('', 'audio', 'nota.mp3')).toBe('[audio]');
    expect(previewOf('', 'image', 'foto.jpg')).toBe('[image]');
    expect(previewOf('', '')).toBe('');
  });

  it('corta un nombre largo', () => {
    expect(previewOf('', 'document', `${'a'.repeat(300)}.pdf`)).toHaveLength(160);
  });
});
