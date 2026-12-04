import { deflateRawSync } from 'zlib';

/**
 * Sticker Lottie de prueba, armado como los de WhatsApp (application/was): un ZIP con animation/animation.json (un
 * cuadrado verde que se mueve, 512×512, 30 cuadros) y un archivo de metadatos. Lo usan el WhatsApp falso
 * (lib/groups-provider-fake.ts, mensajes "lot-") y los tests. `zipFiles` arma un ZIP chico (guardado o deflate).
 */

export const FAKE_LOTTIE_JSON = {
  v: '5.7.4',
  fr: 30,
  ip: 0,
  op: 30,
  w: 512,
  h: 512,
  nm: 'sticker',
  ddd: 0,
  assets: [],
  layers: [
    {
      ddd: 0,
      ind: 1,
      ty: 4,
      nm: 'box',
      sr: 1,
      ks: {
        o: { a: 0, k: 100 },
        r: { a: 0, k: 0 },
        p: { a: 1, k: [{ t: 0, s: [160, 256, 0], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } }, { t: 15, s: [352, 256, 0], i: { x: [0.5], y: [1] }, o: { x: [0.5], y: [0] } }, { t: 30, s: [160, 256, 0] }] },
        a: { a: 0, k: [0, 0, 0] },
        s: { a: 0, k: [100, 100, 100] },
      },
      ao: 0,
      shapes: [
        { ty: 'rc', d: 1, s: { a: 0, k: [200, 200] }, p: { a: 0, k: [0, 0] }, r: { a: 0, k: 24 }, nm: 'rect' },
        { ty: 'fl', c: { a: 0, k: [0.15, 0.68, 0.38, 1] }, o: { a: 0, k: 100 }, r: 1, nm: 'fill' },
      ],
      ip: 0,
      op: 30,
      st: 0,
      bm: 0,
    },
  ],
};

const CRC = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(b: Buffer): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Un ZIP con estos archivos; `deflate` los comprime (si no, van guardados). */
export function zipFiles(files: Array<{ name: string; data: Buffer | string }>, opts: { deflate?: boolean } = {}): Buffer {
  const locals: Buffer[] = [];
  const centrals: Buffer[] = [];
  let offset = 0;
  for (const f of files) {
    const raw = Buffer.isBuffer(f.data) ? f.data : Buffer.from(f.data);
    const body = opts.deflate ? deflateRawSync(raw) : raw;
    const name = Buffer.from(f.name);
    const crc = crc32(raw);
    const method = opts.deflate ? 8 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(method, 8);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(body.length, 18);
    local.writeUInt32LE(raw.length, 22);
    local.writeUInt16LE(name.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(body.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE(offset, 42);
    locals.push(local, name, body);
    centrals.push(central, name);
    offset += local.length + name.length + body.length;
  }
  const dir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(dir.length, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, dir, end]);
}

let cached: Buffer | null = null;

/** El sticker Lottie de prueba (ZIP con deflate, como los de WhatsApp). */
export function fakeLottieWas(): Buffer {
  cached ??= zipFiles(
    [
      { name: 'animation/animation.json.overridden_metadata', data: '{}' },
      { name: 'animation/animation.json', data: JSON.stringify(FAKE_LOTTIE_JSON) },
    ],
    { deflate: true },
  );
  return cached;
}
