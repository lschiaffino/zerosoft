#!/usr/bin/env node
/**
 * Avisa a los buscadores que usan IndexNow (Bing, Yandex, Seznam, Naver, Yep)
 * que cambiaron URLs del sitio público. Google no usa IndexNow: para Google
 * alcanza con el sitemap.
 *
 * La clave es pública a propósito: el protocolo la pide servida en
 * https://zerosoft.ai/<clave>.txt (public/<clave>.txt) para probar que el
 * sitio es nuestro. El script la lee de ese archivo.
 *
 * Uso:
 *   node scripts/indexnow.mjs <url o ruta> [...]       (ej.: /es/tools/business-name-generator)
 *   node scripts/indexnow.mjs --locales /tools/x       (manda /en, /es y /pt de cada ruta)
 *   node scripts/indexnow.mjs --dry-run ...            (muestra lo que mandaría)
 *
 * Solo manda URLs de https://zerosoft.ai (el protocolo rechaza otros hosts).
 * Sale con código 1 si la API no responde 200 o 202.
 */

import { readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** La clave sale del nombre del archivo publicado (public/<32 hex>.txt), así no hay dos copias. */
function readKey() {
  const dir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public');
  const files = readdirSync(dir).filter((f) => /^[a-f0-9]{32}\.txt$/.test(f));
  if (files.length !== 1) throw new Error(`IndexNow: tiene que haber un solo public/<clave>.txt (hay ${files.length})`);
  return files[0].slice(0, -4);
}

export const INDEXNOW_KEY = readKey();
export const HOST = 'zerosoft.ai';
const LOCALES = ['en', 'es', 'pt'];

/** Normaliza rutas y URLs a URLs absolutas de zerosoft.ai, sin repetidas. */
export function indexNowUrls(inputs, { locales = false } = {}) {
  const out = new Set();
  for (const raw of inputs) {
    const url = new URL(raw, `https://${HOST}`);
    if (url.hostname !== HOST && url.hostname !== `www.${HOST}`) {
      throw new Error(`${raw}: solo URLs de ${HOST}`);
    }
    const path = url.pathname.replace(/\/$/, '') || '/';
    if (locales && !/^\/(en|es|pt)(\/|$)/.test(path)) {
      for (const l of LOCALES) out.add(`https://${HOST}/${l}${path === '/' ? '' : path}`);
    } else {
      out.add(`https://${HOST}${path}`);
    }
  }
  return [...out];
}

export function indexNowBody(urls) {
  return {
    host: HOST,
    key: INDEXNOW_KEY,
    keyLocation: `https://${HOST}/${INDEXNOW_KEY}.txt`,
    urlList: urls,
  };
}

async function main() {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry-run');
  const locales = args.includes('--locales');
  const urls = indexNowUrls(args.filter((a) => !a.startsWith('--')), { locales });
  if (urls.length === 0) {
    console.error('Uso: node scripts/indexnow.mjs [--locales] [--dry-run] <url o ruta> [...]');
    process.exit(2);
  }
  // El límite del protocolo es 10.000 URLs por pedido.
  const body = indexNowBody(urls.slice(0, 10_000));
  if (dry) {
    console.log(JSON.stringify(body, null, 2));
    return;
  }
  const res = await fetch('https://api.indexnow.org/indexnow', {
    method: 'POST',
    headers: { 'content-type': 'application/json; charset=utf-8' },
    body: JSON.stringify(body),
  });
  console.log(`IndexNow: ${res.status} (${body.urlList.length} URLs)`);
  if (res.status !== 200 && res.status !== 202) {
    console.error(await res.text());
    process.exit(1);
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((e) => {
    console.error(e.message ?? e);
    process.exit(1);
  });
}
