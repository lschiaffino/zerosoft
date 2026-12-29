import { describe, expect, it } from 'vitest';
import type { DocsBlock } from '@/lib/docs-types';
import { placeUploadedBlock, uploadSlots, type PendingUpload } from '@/lib/docs-upload-queue';
import { versionedFileHref } from '@/lib/docs-files';

/** "Reemplazar" en un bloque de archivo: el mismo bloque toma el archivo nuevo. */

const para = (id: string, content = ''): DocsBlock => ({ id, type: 'paragraph', content });
const old: DocsBlock = {
  id: 'img',
  type: 'image',
  content: '',
  url: '/u/old.png',
  name: 'old.png',
  size: 10,
  mime: 'image/png',
  caption: 'Plano',
  width: 60,
  align: 'left',
  color: 'blue_bg',
  indent: 1,
};
const upload = (type: DocsBlock['type'], name: string, mime: string): DocsBlock => ({ id: 'pending', type, content: '', url: `/u/${name}`, name, size: 99, mime });

describe('placeUploadedBlock con swapId', () => {
  it('reemplaza el archivo en el mismo bloque: id, leyenda, ancho, alineación, color y sangría quedan', () => {
    const out = placeUploadedBlock([para('a', 'x'), old, para('z', 'y')], upload('image', 'new.png', 'image/png'), {
      anchorId: 'a',
      beforeId: null,
      swapId: 'img',
    });
    expect(out.map((b) => b.id)).toEqual(['a', 'img', 'z']);
    expect(out[1]).toEqual({ ...old, url: '/u/new.png', name: 'new.png', size: 99, mime: 'image/png' });
  });

  it('si el archivo es de otro tipo, el bloque lo sigue y pierde el ancho', () => {
    const out = placeUploadedBlock([old], upload('pdf', 'doc.pdf', 'application/pdf'), { anchorId: null, beforeId: null, swapId: 'img' });
    expect(out[0]).toMatchObject({ id: 'img', type: 'pdf', name: 'doc.pdf', caption: 'Plano', align: 'left' });
    expect(out[0].width).toBeUndefined();
  });

  it('si el bloque se borró mientras subía, queda después de su anterior con el mismo id', () => {
    const out = placeUploadedBlock([para('a', 'x'), para('z', 'y')], upload('image', 'new.png', 'image/png'), {
      anchorId: 'a',
      beforeId: null,
      swapId: 'img',
      indent: 0,
    });
    expect(out.map((b) => b.id)).toEqual(['a', 'img', 'z']);
    expect(out[1].url).toBe('/u/new.png');
  });
});

describe('uploadSlots con swapId', () => {
  const up: PendingUpload = { id: 'p', group: 'g', anchorId: 'a', beforeId: null, swapId: 'img', kind: 'image', name: 'n.png', size: 1, status: 'uploading', progress: 5 };
  it('el esqueleto va en lugar del bloque', () => {
    const s = uploadSlots([para('a', 'x'), old], [up]);
    expect(s.swap.get('img')?.map((u) => u.id)).toEqual(['p']);
    expect(s.after.size + s.before.size + s.top.length + s.end.length).toBe(0);
  });
  it('sin el bloque, va después de su anterior', () => {
    const s = uploadSlots([para('a', 'x')], [up]);
    expect(s.swap.size).toBe(0);
    expect(s.after.get('a')?.map((u) => u.id)).toEqual(['p']);
  });
});

describe('versionedFileHref', () => {
  it('cambia cuando cambia el archivo guardado y respeta la query', () => {
    const a = versionedFileHref('/api/docs/files/p/b', '/u/one.png');
    const b = versionedFileHref('/api/docs/files/p/b', '/u/two.png');
    expect(a).toMatch(/^\/api\/docs\/files\/p\/b\?v=[0-9a-z]+$/);
    expect(a).not.toBe(b);
    expect(versionedFileHref('/api/docs/files/p/b', '/u/one.png')).toBe(a);
    expect(versionedFileHref('/api/docs/files/p/b?download=1', '/u/one.png')).toMatch(/\?download=1&v=/);
    expect(versionedFileHref('/x', undefined)).toBe('/x');
  });
});
