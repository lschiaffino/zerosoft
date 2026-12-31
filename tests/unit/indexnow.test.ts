import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { INDEXNOW_KEY, indexNowBody, indexNowUrls } from '../../scripts/indexnow.mjs';

describe('IndexNow', () => {
  it('el archivo de la clave existe en public/ y tiene solo la clave', () => {
    const txt = readFileSync(join(__dirname, '..', '..', 'public', `${INDEXNOW_KEY}.txt`), 'utf8');
    expect(txt.trim()).toBe(INDEXNOW_KEY);
    expect(INDEXNOW_KEY).toMatch(/^[a-f0-9]{32}$/);
  });

  it('normaliza rutas, saca la barra final, pasa www al dominio y no repite', () => {
    expect(indexNowUrls(['/es/tools/x/', 'https://www.zerosoft.ai/es/tools/x', '/en'])).toEqual([
      'https://zerosoft.ai/es/tools/x',
      'https://zerosoft.ai/en',
    ]);
  });

  it('--locales expande una ruta sin idioma a en, es y pt', () => {
    expect(indexNowUrls(['/tools/x'], { locales: true })).toEqual([
      'https://zerosoft.ai/en/tools/x',
      'https://zerosoft.ai/es/tools/x',
      'https://zerosoft.ai/pt/tools/x',
    ]);
  });

  it('rechaza otros hosts', () => {
    expect(() => indexNowUrls(['https://example.com/a'])).toThrow();
  });

  it('el cuerpo apunta a la clave publicada', () => {
    const body = indexNowBody(['https://zerosoft.ai/en']);
    expect(body.host).toBe('zerosoft.ai');
    expect(body.keyLocation).toBe(`https://zerosoft.ai/${INDEXNOW_KEY}.txt`);
  });
});
