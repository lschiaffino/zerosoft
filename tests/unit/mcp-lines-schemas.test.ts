/**
 * Lines en el MCP: las operaciones de escritura más usadas llevan el esquema escrito a mano
 * (lib/mcp/hand-schemas.mjs, LINES_SCHEMAS). Cada campo tiene que seguir leyéndose en el handler: si alguien lo
 * renombra o lo saca, este test avisa antes de que un cliente MCP mande algo que la ruta ignora.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OPERATIONS } from '@/lib/mcp/catalog';
import { LINES_SCHEMAS } from '@/lib/mcp/hand-schemas.mjs';

type Schema = { properties?: Record<string, unknown> };
type Hand = { body: Schema; description?: string; sources?: string[] };

/** El campo se lee: `x.campo`, `x?.campo`, `'campo' in x`, `x['campo']`, `pick('campo')` o en una desestructuración. */
function readsField(text: string, field: string): boolean {
  const f = field.replace(/[$]/g, '\\$&');
  return new RegExp(`\\??\\.${f}\\b|['"\`]${f}['"\`]|\\{[^}=]*\\b${f}\\b[^}=]*\\}\\s*=`).test(text);
}

function routeFile(url: string): string {
  const rel = url.replace(/^\/api\//, '');
  for (const p of [path.join('app/api', rel, 'route.ts'), path.join('lib/routes', rel, 'route.ts')]) if (fs.existsSync(p)) return p;
  throw new Error(`no route file for ${url}`);
}

describe('Lines en el MCP: esquemas de las escrituras más usadas', () => {
  const entries = Object.entries(LINES_SCHEMAS as unknown as Record<string, Hand>);

  it('cubre las operaciones de Lines y quedan como esquema real en el catálogo', () => {
    expect(entries.length).toBeGreaterThanOrEqual(70);
    for (const [key, hand] of entries) {
      const [method, url] = key.split(' ');
      expect(/^\/api\/(v1\/)?groups\//.test(url), key).toBe(true);
      const op = OPERATIONS.find((o) => o.method === method && o.path === url);
      expect(op, key).toBeTruthy();
      expect(op!.quality, key).toBe('real');
      const body = (op!.inputSchema as unknown as { properties: { body: Schema } }).properties.body;
      expect(body, key).toEqual(hand.body);
      // Nada de lo que la derivación juntaba de más (métodos de string, campos de tipos internos).
      for (const junk of ['toLowerCase', 'slice', 'includes', 'map', 'authorKind', 'forward', 'voter']) expect(Object.keys(body.properties ?? {}), key).not.toContain(junk);
    }
  });

  it('ninguna escritura de Lines queda con el esquema incompleto (la fila de paridad del MCP lo dice)', () => {
    const writes = OPERATIONS.filter((o) => o.app === 'groups' && o.method !== 'GET');
    expect(writes.length).toBeGreaterThan(90);
    expect(writes.filter((o) => o.quality !== 'real').map((o) => `${o.method} ${o.path}`)).toEqual([]);
  });

  it('cada campo del esquema lo lee el handler', () => {
    for (const [key, hand] of entries) {
      const [method, url] = key.split(' ');
      const text = fs.readFileSync(routeFile(url), 'utf8');
      // El cuerpo del método (hasta el próximo export): un campo de otro método del archivo no cuenta.
      const start = text.search(new RegExp(`export\\s+(?:async\\s+)?function\\s+${method}\\b|export\\s+const\\s+${method}\\b`));
      expect(start, key).toBeGreaterThanOrEqual(0);
      const next = text.slice(start + 10).search(/\nexport\s/);
      const fn = next < 0 ? text.slice(start) : text.slice(start, start + 10 + next);
      // Lo que el handler le pasa entero a una función de lib se lee allá (sources).
      const extra = (hand.sources ?? []).map((src) => fs.readFileSync(src, 'utf8')).join('\n');
      for (const field of Object.keys(hand.body.properties ?? {})) {
        expect(readsField(fn, field) || readsField(extra, field), `${key}: ${field}`).toBe(true);
      }
    }
  });

  it('las etiquetas: los colores que acepta cleanLabel, y cambiar una pide el nombre (reemplaza la etiqueta)', async () => {
    const { createLabel, updateLabel } = await import('@/lib/groups');
    const { makeUser } = await import('./helpers');
    const ws = (await makeUser('mcp-lines-labels')).id;
    const schemas = LINES_SCHEMAS as unknown as Record<string, { body: { properties: Record<string, { enum?: string[] }>; required?: string[] } }>;
    const colors = schemas['POST /api/groups/labels'].body.properties.color.enum!;
    for (const color of colors) expect((await createLabel(ws, { name: `L ${color}`, color })).color).toBe(color);
    expect(schemas['PATCH /api/groups/labels/[id]'].body.required).toEqual(['name']);
    const l = await createLabel(ws, { name: 'Cambia', color: 'red' });
    await expect(updateLabel(ws, l.id, { color: 'blue' })).rejects.toThrow();
  });
});
