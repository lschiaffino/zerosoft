/**
 * Board e2e: escenas y bibliotecas de Excalidraw con elementos que no entran pegados (embebidos, iframes, links que no
 * son http(s)), y un PNG o SVG con la escena adentro como los exporta Excalidraw. Datos inventados.
 */

export const base = { x: 0, y: 0, width: 160, height: 80, angle: 0, strokeColor: '#1e1e1e', backgroundColor: 'transparent', fillStyle: 'solid', strokeWidth: 2, roughness: 1, opacity: 100, groupIds: [], frameId: null, seed: 1, version: 1, versionNonce: 1, isDeleted: false, boundElements: null, locked: false };
export const unsafe = (prefix: string) => [
  { ...base, id: `${prefix}-rect`, type: 'rectangle', link: 'https://example.com/spec' },
  { ...base, id: `${prefix}-embed`, type: 'embeddable', x: 200, link: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ' },
  { ...base, id: `${prefix}-frame`, type: 'iframe', x: 400, customData: { generationData: { status: 'done', html: '<script>fetch("https://drop-probe.invalid/x")</script>' } } },
  { ...base, id: `${prefix}-diamond`, type: 'diamond', x: 600, link: 'javascript:alert(1)' },
];

// ---------- Un PNG con la escena adentro (como lo exporta Excalidraw con "incluir escena") ----------

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const body = Buffer.concat([Buffer.from(type, 'latin1'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}
/** PNG de 1x1 con la escena en un chunk tEXt (la clave es el tipo de Excalidraw). */
export function pngWithScene(scene: unknown): Buffer {
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');
  const iend = png.length - 12;
  const text = chunk('tEXt', Buffer.concat([Buffer.from('application/vnd.excalidraw+json\0', 'latin1'), Buffer.from(JSON.stringify(scene), 'latin1')]));
  return Buffer.concat([png.subarray(0, iend), text, png.subarray(iend)]);
}

/** SVG con la escena en el comentario que lee Excalidraw (payload versión 2: base64 del JSON). */
export function svgWithScene(scene: unknown): Buffer {
  const payload = Buffer.from(JSON.stringify(scene), 'latin1').toString('base64');
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><!-- svg-source:excalidraw --><!-- payload-type:application/vnd.excalidraw+json --><!-- payload-version:2 --><!-- payload-start -->${payload}<!-- payload-end --><rect width="10" height="10"/></svg>`,
    'utf8',
  );
}

