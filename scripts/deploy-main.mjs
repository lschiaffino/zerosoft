#!/usr/bin/env node
/**
 * Deploy de producción por tanda (docs/deploys.md): construye en Vercel la cabeza de main si zerosoft.ai no la
 * sirve todavía, espera el build y comprueba que el dominio sirva ese commit (si no, lo promueve). Lo corre
 * .github/workflows/deploy-production.yml cada 2 horas, a mano ("deploy now") y con el label `deploy-now`.
 *
 * Variables:
 *   VERCEL_DEPLOY_TOKEN  token de Vercel con acceso al team (secreto). Sin él no hace nada y lo avisa.
 *   VERCEL_TEAM_ID, VERCEL_PROJECT_ID, GITHUB_REPO_ID  a qué proyecto y repo.
 *   GITHUB_REPOSITORY, GITHUB_TOKEN  para leer la cabeza de main.
 *   SITE_URL  dominio de producción (por defecto https://zerosoft.ai).
 *   FORCE=1  construye aunque el dominio ya sirva main.
 *   DRY_RUN=1  solo dice qué haría (lee Vercel y GitHub, no crea ni promueve nada).
 *
 * Nunca imprime el token.
 */
import { appendFileSync } from 'node:fs';
import { planDeploy, PENDING_STATES } from './deploy-plan.mjs';

const env = process.env;
const TOKEN = env.VERCEL_DEPLOY_TOKEN?.trim();
const TEAM = env.VERCEL_TEAM_ID;
const PROJECT = env.VERCEL_PROJECT_ID;
const REPO_ID = Number(env.GITHUB_REPO_ID);
const SITE = (env.SITE_URL || 'https://zerosoft.ai').replace(/\/$/, '');
const FORCE = env.FORCE === '1' || env.FORCE === 'true';
const DRY_RUN = env.DRY_RUN === '1';
const BUILD_TIMEOUT_MS = 45 * 60_000;
const VERIFY_TIMEOUT_MS = 5 * 60_000;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const short = (sha) => (sha ? sha.slice(0, 8) : '—');

function summary(line) {
  console.log(line);
  if (env.GITHUB_STEP_SUMMARY) appendFileSync(env.GITHUB_STEP_SUMMARY, `${line}\n`);
}

async function vercel(path, init = {}) {
  const sep = path.includes('?') ? '&' : '?';
  const res = await fetch(`https://api.vercel.com${path}${sep}teamId=${TEAM}`, {
    ...init,
    headers: { authorization: `Bearer ${TOKEN}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Vercel ${init.method ?? 'GET'} ${path.split('?')[0]}: ${res.status} ${body?.error?.code ?? ''} ${body?.error?.message ?? ''}`.trim());
  return body;
}

async function mainHead() {
  const res = await fetch(`https://api.github.com/repos/${env.GITHUB_REPOSITORY}/commits/main`, {
    headers: { accept: 'application/vnd.github+json', ...(env.GITHUB_TOKEN ? { authorization: `Bearer ${env.GITHUB_TOKEN}` } : {}) },
  });
  if (!res.ok) throw new Error(`GitHub main: ${res.status}`);
  return (await res.json()).sha;
}

/** El commit que sirve el dominio ahora (/api/version, sin caché). */
async function servedSha() {
  try {
    const res = await fetch(`${SITE}/api/version?t=${Date.now()}`, { headers: { 'cache-control': 'no-cache' } });
    if (!res.ok) return null;
    const { build } = await res.json();
    return typeof build === 'string' && build ? build : null;
  } catch {
    return null;
  }
}

async function recentProduction() {
  const { deployments = [] } = await vercel(`/v6/deployments?projectId=${PROJECT}&target=production&limit=20`);
  return deployments.map((d) => ({
    id: d.uid,
    sha: d.meta?.githubCommitSha ?? null,
    state: d.state ?? d.readyState,
    createdAt: d.created,
  }));
}

async function waitReady(id) {
  const until = Date.now() + BUILD_TIMEOUT_MS;
  while (Date.now() < until) {
    const d = await vercel(`/v13/deployments/${id}`);
    const state = d.readyState ?? d.status;
    if (!PENDING_STATES.has(state)) return state;
    await sleep(20_000);
  }
  return 'TIMEOUT';
}

async function promote(id) {
  await vercel(`/v10/projects/${PROJECT}/promote/${id}`, { method: 'POST' });
}

/** Espera a que el dominio sirva `sha`; si no llega, promueve el deploy `id` y espera otra vez. */
async function verify(sha, id) {
  for (const attempt of [1, 2]) {
    const until = Date.now() + VERIFY_TIMEOUT_MS;
    while (Date.now() < until) {
      const served = await servedSha();
      if (served === sha) {
        summary(`${SITE} sirve ${short(sha)}.`);
        return true;
      }
      await sleep(15_000);
    }
    if (attempt === 1) {
      summary(`${SITE} todavía no sirve ${short(sha)}: se promueve ${id}.`);
      await promote(id);
    }
  }
  return false;
}

async function main() {
  if (!TOKEN) {
    summary('Sin VERCEL_DEPLOY_TOKEN: no se despliega nada (docs/deploys.md, "Qué hace falta").');
    return 0;
  }
  if (!TEAM || !PROJECT || !REPO_ID) throw new Error('Faltan VERCEL_TEAM_ID, VERCEL_PROJECT_ID o GITHUB_REPO_ID.');
  const mainSha = await mainHead();
  summary(`main: ${short(mainSha)}${FORCE ? ' (forzado)' : ''}`);

  for (let round = 0; round < 6; round++) {
    const served = await servedSha();
    const plan = planDeploy({ mainSha, servedSha: served, deployments: await recentProduction(), force: FORCE && round === 0 });
    summary(`- ${SITE} sirve ${short(served)} → ${plan.action}${'id' in plan ? ` ${plan.id}` : ''}`);
    if (plan.action === 'live' || DRY_RUN) return 0;
    if (plan.action === 'wait') {
      const state = await waitReady(plan.id);
      summary(`  ${plan.id} terminó: ${state}`);
      if (plan.sameSha && state === 'READY') return (await verify(mainSha, plan.id)) ? 0 : 1;
      continue;
    }
    if (plan.action === 'promote') {
      await promote(plan.id);
      return (await verify(mainSha, plan.id)) ? 0 : 1;
    }
    const created = await vercel('/v13/deployments', {
      method: 'POST',
      body: JSON.stringify({
        name: 'zerosoftware.ai',
        project: PROJECT,
        target: 'production',
        gitSource: { type: 'github', repoId: REPO_ID, ref: 'main', sha: mainSha },
        meta: { batchedDeploy: '1' },
      }),
    });
    summary(`  build ${created.id} (${created.url ?? ''})`);
    const state = await waitReady(created.id);
    summary(`  ${created.id} terminó: ${state}`);
    if (state !== 'READY') return 1;
    return (await verify(mainSha, created.id)) ? 0 : 1;
  }
  summary('Demasiadas vueltas esperando otros deploys: queda para la próxima tanda.');
  return 1;
}

main().then(
  (code) => process.exit(code),
  (err) => {
    summary(`Error: ${err instanceof Error ? err.message : String(err)}`);
    process.exit(1);
  },
);
