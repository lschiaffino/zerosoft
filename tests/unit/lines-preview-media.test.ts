import { describe, expect, it } from 'vitest';
import { previewOf } from '@/lib/groups';

describe('Lines: vista previa de un mensaje con archivo', () => {
  it('una foto o un video sin texto dicen qué son, no el nombre del archivo', () => {
    expect(previewOf('', 'image/jpeg', 'IMG_2231.jpg')).toBe('[image]');
    expect(previewOf('', 'video/mp4', 'VID_0042.mp4')).toBe('[video]');
    expect(previewOf('', 'image/png')).toBe('[image]');
  });

  it('un documento o un audio sin texto muestran su nombre', () => {
    expect(previewOf('', 'application/pdf', 'informe.pdf')).toBe('informe.pdf');
    expect(previewOf('', 'audio/mpeg', 'entrevista.mp3')).toBe('entrevista.mp3');
    expect(previewOf('', 'application/pdf')).toBe('[file]');
  });

  it('con texto, el texto', () => {
    expect(previewOf('  mirá   esto ', 'image/jpeg', 'IMG_2231.jpg')).toBe('mirá esto');
  });
});
