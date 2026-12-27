#!/usr/bin/env node
/**
 * Arma lib/emoji-data.generated.json: todos los emojis estándar con su nombre corto y sus palabras de
 * búsqueda en inglés, español y portugués. Lo usan el selector de íconos de Docs y `:nombre` en el texto.
 *
 * Los datos salen de emojibase-data (MIT), que a su vez toma los nombres de Unicode CLDR. No es una
 * dependencia del proyecto: se instala aparte y se le pasa la carpeta.
 *
 *   npm install --prefix /tmp/emoji emojibase-data@18
 *   node scripts/gen-emoji-data.mjs /tmp/emoji/node_modules/emojibase-data
 *
 * Las variantes de tono de piel no se listan aparte: van como cuarto elemento de la fila del emoji
 * base (los cinco tonos, del más claro al más oscuro), y solo si las cinco existen en Emoji 15.1 o antes.
 * Quedan afuera los componentes sueltos y los emojis posteriores a Emoji 15.1 (todavía se ven como un
 * cuadrado en muchos sistemas).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const src = process.argv[2];
if (!src) {
  console.error('Uso: node scripts/gen-emoji-data.mjs <carpeta de emojibase-data>');
  process.exit(1);
}
const read = (p) => JSON.parse(readFileSync(join(src, p), 'utf8'));
const MAX_VERSION = 15.1;
/** Grupos de Unicode, en su orden. El 2 (componentes: tonos de piel, pelo) no se lista. */
const GROUPS = { 0: 'smileys', 1: 'people', 3: 'nature', 4: 'food', 5: 'travel', 6: 'activities', 7: 'objects', 8: 'symbols', 9: 'flags' };

const norm = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const words = (s) => norm(s).split(/[^a-z0-9+]+/).filter((w) => w.length > 1 || /\d|\+/.test(w));
const list = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);

const en = read('en/data.json');
const byHex = (locale) => new Map(read(`${locale}/data.json`).map((e) => [e.hexcode, e]));
const es = byHex('es');
const pt = byHex('pt');
const codes = ['github', 'emojibase', 'cldr'].map((set) => read(`en/shortcodes/${set}.json`));

const groups = new Map(Object.values(GROUPS).map((key) => [key, []]));
const version = JSON.parse(readFileSync(join(src, 'package.json'), 'utf8')).version;
for (const e of en.sort((a, b) => a.order - b.order)) {
  const key = GROUPS[e.group];
  if (!key || e.version > MAX_VERSION) continue;
  // Nombre corto: el de GitHub si existe (":thumbsup:"), si no el de emojibase o el de CLDR.
  const short = codes.flatMap((set) => list(set[e.hexcode])).map((c) => norm(c));
  const name = short.find((c) => /^[a-z0-9_]+$/.test(c)) ?? short[0] ?? words(e.label).join('_');
  const seen = new Set();
  const out = [];
  const add = (w) => {
    if (!w || seen.has(w)) return;
    seen.add(w);
    out.push(w);
  };
  for (const c of short) add(c);
  for (const loc of [e, es.get(e.hexcode), pt.get(e.hexcode)]) {
    if (!loc) continue;
    for (const w of words(loc.label)) add(w);
    for (const tag of loc.tags ?? []) for (const w of words(tag)) add(w);
  }
  // Un tono para todo el emoji: en las parejas (🧑‍🤝‍🧑) es el mismo tono para las dos personas.
  const skins = [1, 2, 3, 4, 5].map((t) =>
    (e.skins ?? []).find((s) => s.version <= MAX_VERSION && (s.tone === t || (Array.isArray(s.tone) && s.tone.every((x) => x === t))))?.emoji,
  );
  const row = [e.emoji, name, out.join(' ')];
  if (skins.every(Boolean)) row.push(skins);
  groups.get(key).push(row);
}

const data = { source: `emojibase-data ${version}`, groups: [...groups].map(([key, emojis]) => ({ key, emojis })) };
writeFileSync('lib/emoji-data.generated.json', `${JSON.stringify(data)}\n`);
console.log(
  data.groups.map((g) => `${g.key} ${g.emojis.length}`).join(', '),
  '| total',
  data.groups.reduce((n, g) => n + g.emojis.length, 0),
  '| con tonos',
  data.groups.reduce((n, g) => n + g.emojis.filter((r) => r[3]).length, 0),
);
