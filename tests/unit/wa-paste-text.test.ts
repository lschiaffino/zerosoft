import { describe, expect, it } from 'vitest';
import { pastedFiles } from '@/components/groups/wa/attachments';

/**
 * Pegar en el campo del chat (Lines e Inbox): Excel, Word, Google Docs o Numbers ponen el texto y una imagen de lo
 * copiado. Antes se adjuntaba la imagen (la tabla llegaba como foto); ahora gana el texto. Una captura, una imagen
 * copiada de la web o un archivo del Finder se siguen adjuntando.
 */

const file = (name: string, type: string) => new File([new Uint8Array([1, 2, 3])], name, { type });

function clip(files: File[], data: Record<string, string> = {}): DataTransfer {
  return {
    files: files as unknown as FileList,
    items: [] as unknown as DataTransferItemList,
    types: [...Object.keys(data), ...(files.length ? ['Files'] : [])],
    getData: (k: string) => data[k] ?? '',
  } as unknown as DataTransfer;
}

describe('pastedFiles', () => {
  it('Excel: celdas con su imagen pegan el texto', () => {
    const dt = clip([file('image.png', 'image/png')], { 'text/plain': 'Producto\tPrecio\nAlfajor\t1200\n', 'text/html': '<table><tr><td>Producto</td></tr></table>' });
    expect(pastedFiles(dt)).toEqual([]);
  });

  it('Word: un párrafo con su imagen pega el texto', () => {
    const dt = clip([file('image.png', 'image/png')], { 'text/plain': 'Hola, te paso el presupuesto.', 'text/html': '<p class=MsoNormal>Hola</p>' });
    expect(pastedFiles(dt)).toEqual([]);
  });

  it('una captura de pantalla (solo la imagen) se adjunta', () => {
    const shot = file('image.png', 'image/png');
    expect(pastedFiles(clip([shot]))).toEqual([shot]);
  });

  it('"Copiar imagen" de la web (HTML con la imagen, sin texto) se adjunta', () => {
    const img = file('image.png', 'image/png');
    expect(pastedFiles(clip([img], { 'text/html': '<img src="https://example.com/a.png">', 'text/plain': '  ' }))).toEqual([img]);
  });

  it('una foto copiada del Finder (el texto es su nombre) se adjunta', () => {
    const a = file('Foto 1.jpg', 'image/jpeg');
    const b = file('Foto 2.jpg', 'image/jpeg');
    expect(pastedFiles(clip([a], { 'text/plain': 'Foto 1.jpg' }))).toEqual([a]);
    expect(pastedFiles(clip([a, b], { 'text/plain': 'Foto 1.jpg\nFoto 2.jpg' }))).toEqual([a, b]);
    expect(pastedFiles(clip([a], { 'text/plain': '/Users/ana/Desktop/Foto 1.jpg' }))).toEqual([a]);
  });

  it('un archivo que no es imagen se adjunta aunque venga con texto', () => {
    const pdf = file('presupuesto.pdf', 'application/pdf');
    expect(pastedFiles(clip([pdf], { 'text/plain': 'algo' }))).toEqual([pdf]);
  });

  it('sin archivos, nada', () => {
    expect(pastedFiles(clip([], { 'text/plain': 'hola' }))).toEqual([]);
    expect(pastedFiles(null)).toEqual([]);
  });
});
