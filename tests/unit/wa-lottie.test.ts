/**
 * Stickers Lottie de WhatsApp (application/was) en Lines e Inbox: cuándo se dibujan con Lottie, cómo se abre el ZIP
 * (guardado o deflate, .tgs en gzip o JSON suelto) y qué se descarta (archivos rotos, animaciones sin medidas, topes,
 * imágenes que se pedirían a otra URL).
 */
import { gzipSync } from 'zlib';
import { describe, expect, it } from 'vitest';
import { LOTTIE_MAX_FILE, lottieContainer, lottieFromBytes, pickAnimationEntry, sanitizeLottie, stickerView, zipEntries } from '@/lib/wa-lottie';
import { FAKE_LOTTIE_JSON, fakeLottieWas, zipFiles } from '@/lib/wa-lottie-fixtures';
import { isAllowedUpload } from '@/lib/uploads';

const u8 = (b: Buffer) => new Uint8Array(b.buffer, b.byteOffset, b.byteLength);

describe('stickerView: cómo se dibuja un sticker', () => {
  it('Lottie con archivo: lottie', () => {
    expect(stickerView({ lottie: true, url: '/api/groups/media/m1' })).toBe('lottie');
    expect(stickerView({ url: '/api/inbox/media/m1', mime: 'application/was' })).toBe('lottie');
    expect(stickerView({ url: '/x', mime: 'application/x-tgsticker; charset=binary' })).toBe('lottie');
  });
  it('sin archivo: el lugar vacío, sea o no Lottie', () => {
    expect(stickerView({ lottie: true, url: '' })).toBe('missing');
    expect(stickerView({ url: null })).toBe('missing');
  });
  it('WebP (quieto o animado): la imagen', () => {
    expect(stickerView({ url: '/x', mime: 'image/webp' })).toBe('image');
    expect(stickerView({ url: '/x' })).toBe('image');
  });
});

describe('guardado', () => {
  it('Lines guarda el sticker Lottie que baja sin nombre (application/was, un ZIP)', () => {
    expect(isAllowedUpload('whatsapp-3EB0ABC', 'application/was')).toBe(true);
  });
});

describe('lottieContainer', () => {
  it('reconoce ZIP, gzip y JSON', () => {
    expect(lottieContainer(u8(fakeLottieWas()))).toBe('zip');
    expect(lottieContainer(u8(gzipSync('{}')))).toBe('gzip');
    expect(lottieContainer(new TextEncoder().encode('  \n{"v":1}'))).toBe('json');
    expect(lottieContainer(new TextEncoder().encode('RIFF....WEBP'))).toBeNull();
    expect(lottieContainer(new Uint8Array())).toBeNull();
  });
});

describe('zipEntries y pickAnimationEntry', () => {
  it('lee el directorio central y elige animation/animation.json antes que los metadatos', () => {
    const entries = zipEntries(u8(fakeLottieWas()))!;
    expect(entries.map((e) => e.name)).toEqual(['animation/animation.json.overridden_metadata', 'animation/animation.json']);
    expect(pickAnimationEntry(entries)?.name).toBe('animation/animation.json');
  });
  it('sin animation.json: el primer .json que no es de metadatos', () => {
    const zip = zipFiles([
      { name: 'meta/metadata.json', data: '{}' },
      { name: 'anim/sticker.json', data: '{}' },
    ]);
    expect(pickAnimationEntry(zipEntries(u8(zip))!)?.name).toBe('anim/sticker.json');
  });
  it('un ZIP cortado no se lee', () => {
    const zip = fakeLottieWas();
    expect(zipEntries(u8(zip.subarray(0, zip.length - 30)))).toBeNull();
    expect(zipEntries(new TextEncoder().encode('PK\u0003\u0004 nada'))).toBeNull();
  });
});

describe('lottieFromBytes', () => {
  it('el sticker de WhatsApp (ZIP con deflate)', async () => {
    const anim = await lottieFromBytes(u8(fakeLottieWas()));
    expect(anim).toMatchObject({ w: 512, h: 512, fr: 30, ip: 0, op: 30 });
    expect(anim?.layers).toHaveLength(1);
  });
  it('ZIP guardado, .tgs (gzip) y JSON suelto', async () => {
    const json = JSON.stringify(FAKE_LOTTIE_JSON);
    expect(await lottieFromBytes(u8(zipFiles([{ name: 'animation/animation.json', data: json }])))).toMatchObject({ w: 512 });
    expect(await lottieFromBytes(u8(gzipSync(json)))).toMatchObject({ w: 512 });
    expect(await lottieFromBytes(new TextEncoder().encode(json))).toMatchObject({ w: 512 });
  });
  it('lo que no es una animación: null (y se ve el lugar del sticker)', async () => {
    expect(await lottieFromBytes(new TextEncoder().encode('{"hola":1}'))).toBeNull();
    expect(await lottieFromBytes(new TextEncoder().encode('{roto'))).toBeNull();
    expect(await lottieFromBytes(u8(zipFiles([{ name: 'leeme.txt', data: 'x' }])))).toBeNull();
    expect(await lottieFromBytes(new Uint8Array())).toBeNull();
    expect(await lottieFromBytes(new Uint8Array(LOTTIE_MAX_FILE + 1).fill(0x7b))).toBeNull();
  });
  it('un gzip que se infla de más se corta', async () => {
    const bomb = gzipSync(Buffer.alloc(8 * 1024 * 1024, 0x20));
    expect(await lottieFromBytes(u8(bomb))).toBeNull();
  });
});

describe('sanitizeLottie', () => {
  it('pide medidas, cuadros y capas dentro de los topes', () => {
    expect(sanitizeLottie(FAKE_LOTTIE_JSON)).not.toBeNull();
    expect(sanitizeLottie({ ...FAKE_LOTTIE_JSON, w: 0 })).toBeNull();
    expect(sanitizeLottie({ ...FAKE_LOTTIE_JSON, w: 100_000 })).toBeNull();
    expect(sanitizeLottie({ ...FAKE_LOTTIE_JSON, op: 0 })).toBeNull();
    expect(sanitizeLottie({ ...FAKE_LOTTIE_JSON, layers: 'x' })).toBeNull();
    expect(sanitizeLottie([])).toBeNull();
    expect(sanitizeLottie(null)).toBeNull();
  });
  it('las imágenes de otra URL se cambian por una transparente; las de adentro quedan', () => {
    const anim = sanitizeLottie({
      ...FAKE_LOTTIE_JSON,
      assets: [
        { id: 'a', w: 10, h: 10, u: 'https://tracker.example/', p: 'pixel.png', e: 0 },
        { id: 'b', w: 10, h: 10, u: '', p: 'data:image/png;base64,AAAA', e: 1 },
        { id: 'comp', layers: [] },
      ],
    })!;
    const [a, b, comp] = anim.assets as Array<Record<string, unknown>>;
    expect(String(a.p)).toMatch(/^data:image\//);
    expect(a.u).toBe('');
    expect(b.p).toBe('data:image/png;base64,AAAA');
    expect(comp).toEqual({ id: 'comp', layers: [] });
  });
});
