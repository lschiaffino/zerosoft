/**
 * Crew: los scripts que corren dentro de la VM de cada tarea. Texto puro (los prueba tests/unit/crew.test.ts).
 *
 * - run.sh: instala el agente fuera del repo, lo corre con el prompt (leído de un archivo, nunca interpolado en el
 *   shell) y al final junta los cambios. Sale con el código del agente.
 * - fmt.cjs: pasa el stream-json de Claude Code a líneas legibles (texto del agente y "$ herramienta …") y, al
 *   terminar, deja en usage.json lo que gastó (costo y tokens) para el gasto del mes del workspace.
 * - restore.cjs (solo en seguimientos): pone en el árbol los archivos que dejaron las rondas anteriores, sin commit,
 *   así el agente los ve como cambios suyos (`git diff`) y collect.cjs junta todo contra el mismo commit base.
 * - setup.sh (si el repo tiene un entorno en Ajustes de Crew): el comando de preparación del repo (instalar
 *   dependencias, generar archivos), después de restaurar y antes del agente, sin la clave del modelo y con tope de
 *   tiempo. Si falla, la tarea termina con setup_failed sin correr el agente.
 * - collect.cjs: `git add -A` y, contra el commit base, la lista de archivos cambiados con su contenido (para el PR,
 *   que arma el servidor con la API de GitHub) y el diff para mirar. Nunca hace push: el token de GitHub no entra a
 *   la VM después del clon.
 */

import { LIMITS, modelFor } from './types';

export const CREW_DIR = '/tmp/crew';
export const TOOLS_DIR = '/tmp/crew-tools';
export const REPO_DIR = '/vercel/sandbox';

/**
 * Limpia cualquier credencial que haya dejado el clon y crea la rama de la tarea. Argumentos posicionales:
 * $1 = URL pública del repo (sin credenciales), $2 = rama. Imprime al final el sha base y la config de git (el
 * servidor revisa que el token no aparezca en ningún lado antes de seguir).
 */
export const SETUP_SCRIPT = `set -u
cd ${REPO_DIR}
git remote set-url origin "$1"
for k in $(git config --local --name-only --get-regexp '^http\\..*extraheader$' 2>/dev/null); do git config --local --unset-all "$k"; done
git config --local --unset-all credential.helper 2>/dev/null || true
rm -f ~/.git-credentials
git checkout -q -b "$2" || exit 3
mkdir -p ${CREW_DIR}
echo "BASE=$(git rev-parse HEAD)"
git config --local --list 2>/dev/null
git config --global --list 2>/dev/null
cat ~/.git-credentials 2>/dev/null
exit 0
`;

/**
 * budgetUsd: lo que queda del tope mensual del workspace (null sin tope). Claude Code se corta solo al llegar
 * (--max-budget-usd); Codex no tiene un tope así y se controla entre rondas.
 * model: el modelo de Claude Code (`--model`) o el nivel de razonamiento de Codex; solo valores de la lista cerrada
 * (CREW_MODEL_CHOICES): cualquier otra cosa se ignora y corre el del agente.
 */
export function runScript(agent: 'claude-code' | 'codex', budgetUsd: number | null = null, model = ''): string {
  const budget = agent === 'claude-code' && budgetUsd !== null && Number.isFinite(budgetUsd) ? ` --max-budget-usd ${Math.max(0.01, budgetUsd).toFixed(2)}` : '';
  const choice = modelFor(agent, model);
  const modelArg = !choice ? '' : agent === 'codex' ? ` -c model_reasoning_effort=${choice}` : ` --model ${choice}`;
  const modelLine = !choice ? '' : agent === 'codex' ? `echo "▸ Reasoning effort: ${choice}"\n` : `echo "▸ Model: ${choice}"\n`;
  const install =
    agent === 'codex'
      ? `npm install --prefix ${TOOLS_DIR} --no-audit --no-fund --loglevel=error @openai/codex@latest >/dev/null 2>&1`
      : `npm install --prefix ${TOOLS_DIR} --no-audit --no-fund --loglevel=error @anthropic-ai/claude-code@latest >/dev/null 2>&1`;
  const run =
    agent === 'codex'
      ? `${TOOLS_DIR}/node_modules/.bin/codex exec --full-auto --skip-git-repo-check${modelArg} "$(cat ${CREW_DIR}/prompt.txt)" 2>&1`
      : `${TOOLS_DIR}/node_modules/.bin/claude -p "$(cat ${CREW_DIR}/prompt.txt)" --dangerously-skip-permissions --output-format stream-json --verbose${modelArg}${budget} 2>&1 | node ${CREW_DIR}/fmt.cjs`;
  return `#!/bin/bash
set -uo pipefail
BASE_SHA="$1"
echo "▸ Installing ${agent}"
mkdir -p ${TOOLS_DIR}
if ! ${install}; then echo "▸ Could not install ${agent}"; exit 90; fi
cd ${REPO_DIR}
if [ -f ${CREW_DIR}/restore.json ]; then
  if ! node ${CREW_DIR}/restore.cjs ${CREW_DIR}/restore.json; then echo "▸ Could not restore the earlier changes"; exit 91; fi
fi
if [ -f ${CREW_DIR}/setup.sh ]; then
  echo "▸ Setting up the environment"
  if ! env -u ANTHROPIC_API_KEY -u OPENAI_API_KEY timeout ${LIMITS.setupMinutes * 60} bash ${CREW_DIR}/setup.sh < /dev/null 2>&1; then
    echo "▸ The environment setup failed"
    # Sin correr el agente, pero con los cambios de las rondas anteriores (un seguimiento no los pierde).
    node ${CREW_DIR}/collect.cjs "$BASE_SHA" ${CREW_DIR}/result.json >/dev/null 2>&1 || true
    exit 92
  fi
  echo "▸ Environment ready"
fi
echo "▸ Working on $(git rev-parse --abbrev-ref HEAD)"
${modelLine}${run}
code=$?
echo "▸ Collecting changes"
node ${CREW_DIR}/collect.cjs "$BASE_SHA" ${CREW_DIR}/result.json || echo "▸ Could not collect the changes"
echo "▸ Agent exited with code $code"
exit $code
`;
}

export const FMT_SCRIPT = `'use strict';
const fs = require('fs');
const rl = require('readline').createInterface({ input: process.stdin });
const short = (v) => String(v == null ? '' : v).replace(/\\s+/g, ' ').slice(0, 160);
rl.on('line', (line) => {
  let ev;
  try { ev = JSON.parse(line); } catch { if (line.trim()) console.log(line); return; }
  if (ev.type === 'assistant' && ev.message && Array.isArray(ev.message.content)) {
    for (const c of ev.message.content) {
      if (c.type === 'text' && c.text) console.log(c.text);
      else if (c.type === 'tool_use') {
        const i = c.input || {};
        console.log('$ ' + c.name + ' ' + short(i.command || i.file_path || i.path || i.pattern || i.url || i.description || ''));
      }
    }
  } else if (ev.type === 'result') {
    const cost = typeof ev.total_cost_usd === 'number' && isFinite(ev.total_cost_usd) ? ev.total_cost_usd : null;
    if (cost !== null) {
      const u = ev.usage || {};
      const input = (u.input_tokens || 0) + (u.cache_creation_input_tokens || 0) + (u.cache_read_input_tokens || 0);
      try { fs.writeFileSync('${CREW_DIR}/usage.json', JSON.stringify({ costUsd: cost, inputTokens: input, outputTokens: u.output_tokens || 0 })); } catch {}
    }
    console.log('▸ Agent finished' + (ev.num_turns ? ' after ' + ev.num_turns + ' turns' : '') + (ev.is_error ? ' with an error' : '') + (cost !== null ? ' ($' + cost.toFixed(2) + ')' : ''));
  }
});
`;

export const COLLECT_SCRIPT = `'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const base = process.argv[2];
const out = process.argv[3];
const MAX_FILE = 1024 * 1024;
const MAX_PATCH = 400000;
const git = (args) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
git(['add', '-A']);
const parts = git(['diff', '--cached', '--name-status', '-z', '--no-renames', base]).split('\\0').filter(Boolean);
const files = [];
const skipped = [];
for (let i = 0; i + 1 < parts.length; i += 2) {
  const st = parts[i][0];
  const path = parts[i + 1];
  if (st === 'D') { files.push({ path, status: 'deleted', content: '', mode: '100644' }); continue; }
  let stat;
  try { stat = fs.lstatSync(path); } catch { skipped.push(path); continue; }
  if (!stat.isFile() || stat.size > MAX_FILE) { skipped.push(path); continue; }
  files.push({ path, status: st === 'A' ? 'added' : 'modified', content: fs.readFileSync(path).toString('base64'), mode: stat.mode & 0o111 ? '100755' : '100644' });
}
let additions = 0, deletions = 0;
for (const l of git(['diff', '--cached', '--numstat', base]).split('\\n')) {
  const m = /^(\\d+|-)\\t(\\d+|-)\\t/.exec(l);
  if (m) { additions += m[1] === '-' ? 0 : Number(m[1]); deletions += m[2] === '-' ? 0 : Number(m[2]); }
}
let patch = git(['diff', '--cached', '--no-color', '--no-ext-diff', base]);
const truncated = patch.length > MAX_PATCH;
if (truncated) patch = patch.slice(0, MAX_PATCH);
fs.writeFileSync(out, JSON.stringify({ files, skipped, patch, truncated, additions, deletions, filesChanged: files.length + skipped.length }));
`;

/**
 * Pone en el árbol los archivos de las rondas anteriores. Argumento: la ruta de restore.json ([{ path, status,
 * content (base64), mode }], ya validado en el servidor). Vuelve a validar cada ruta: relativa, sin '..', fuera de
 * .git y sin salir del repo por un link simbólico.
 */
export const RESTORE_SCRIPT = `'use strict';
const fs = require('fs');
const path = require('path');
const root = fs.realpathSync(process.cwd());
const files = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
let n = 0;
for (const f of files) {
  const p = String(f.path || '');
  const parts = p.split('/');
  if (!p || p.startsWith('/') || p.includes('\\\\') || parts.some((x) => !x || x === '.' || x === '..') || parts[0] === '.git') throw new Error('bad path');
  const abs = path.join(root, p);
  const dir = path.dirname(abs);
  fs.mkdirSync(dir, { recursive: true });
  const real = fs.realpathSync(dir);
  if (real !== root && !real.startsWith(root + path.sep)) throw new Error('bad path');
  if (f.status === 'deleted') { fs.rmSync(abs, { force: true }); n += 1; continue; }
  fs.rmSync(abs, { force: true });
  fs.writeFileSync(abs, Buffer.from(String(f.content || ''), 'base64'));
  fs.chmodSync(abs, f.mode === '100755' ? 0o755 : 0o644);
  n += 1;
}
console.log('▸ Restored ' + n + ' changed ' + (n === 1 ? 'file' : 'files') + ' from earlier rounds');
`;

/** Cada pedido anterior va recortado: el agente necesita la idea, no el texto entero. */
const HISTORY_ITEM = 2000;

/**
 * Lo que va antes del pedido de la persona: dónde está y qué no hacer. En un seguimiento, también qué se pidió antes
 * y que el árbol ya tiene esos cambios.
 */
export function agentPrompt(prompt: string, branch: string, history: readonly string[] = []): string {
  const head = [
    `You are working in a git repository, on the branch ${branch}. Make the changes the task asks for in this working tree.`,
    'Do not push, do not create pull requests, and do not change git remotes or credentials: the changes are collected from the working tree when you finish.',
    'When you are done, reply with a short summary of what you changed.',
    '',
  ];
  if (!history.length) return [...head, 'Task:', prompt].join('\n');
  const earlier = history.map((h, i) => {
    const text = h.length > HISTORY_ITEM ? `${h.slice(0, HISTORY_ITEM)}…` : h;
    return `${i + 1}. ${text.replace(/\n/g, '\n   ')}`;
  });
  return [
    ...head,
    'This is a follow-up on the same branch. The working tree already has the uncommitted changes made for the earlier requests below: run `git status` and `git diff` to see them, and keep them unless the follow-up asks otherwise.',
    '',
    'Earlier requests, oldest first:',
    ...earlier,
    '',
    'Follow-up request:',
    prompt,
  ].join('\n');
}
