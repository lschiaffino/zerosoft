#!/usr/bin/env node
/**
 * ¿Ya está en producción este commit? (docs/deploys.md). Con los deploys por tanda, mergear no es desplegar:
 * zerosoft.ai sirve un commit de main que puede ser más nuevo que el tuyo (lo incluye) o más viejo (todavía no).
 *
 * Uso: node scripts/deploy-status.mjs [sha]   (por defecto, origin/main)
 * Sale con 0 si zerosoft.ai ya sirve ese commit o uno que lo contiene, y con 3 si todavía no. No necesita tokens.
 */
import { execFileSync } from 'node:child_process';
import { nextBatchAt } from './deploy-plan.mjs';

const SITE = (process.env.SITE_URL || 'https://zerosoft.ai').replace(/\/$/, '');
const git = (...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();

try {
  git('fetch', '-q', 'origin', 'main');
} catch {
  // Sin red a GitHub se compara con lo que haya local.
}
const wanted = git('rev-parse', process.argv[2] || 'origin/main');
const res = await fetch(`${SITE}/api/version?t=${Date.now()}`, { headers: { 'cache-control': 'no-cache' } });
const served = res.ok ? (await res.json()).build : null;
if (!served) {
  console.error(`${SITE}/api/version no respondió (${res.status}).`);
  process.exit(1);
}

let included = served === wanted;
if (!included) {
  try {
    git('merge-base', '--is-ancestor', wanted, served);
    included = true;
  } catch {
    included = false;
  }
}

if (included) {
  console.log(`En producción: ${SITE} sirve ${served.slice(0, 8)}, que incluye ${wanted.slice(0, 8)}.`);
  process.exit(0);
}
const next = nextBatchAt();
console.log(
  `Todavía no: ${SITE} sirve ${served.slice(0, 8)} y no incluye ${wanted.slice(0, 8)}.\n` +
    `Sale en la próxima tanda, ~${next.toISOString().slice(11, 16)} UTC (si ya está en main).\n` +
    'Para desplegar ya: gh workflow run deploy-production.yml -R lschiaffino/zerosoft',
);
process.exit(3);
