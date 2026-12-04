/**
 * Informe diario de gasto en Vercel (/api/cron/cost-report): cuánto se gastó ayer, en qué (servicio y proyecto),
 * cuántos deploys hubo, la tendencia contra el promedio de 7 días y la recomendación más importante.
 *
 * Datos: los cargos FOCUS del team (`GET /v1/billing/charges`, por día de facturación, que empieza a medianoche de
 * Los Ángeles) y los deploys (`GET /v6/deployments`). El costo por ruta pide Observability Plus, que está apagado:
 * el informe no lo trae. Server-only; las funciones que arman el informe no usan red y tienen tests
 * (tests/unit/vercel-cost-report.test.ts).
 */
import { escapeHtml } from './email';

export interface Charge {
  /** Inicio del día de facturación (ISO, p. ej. 2026-11-28T08:00:00.000Z). */
  periodStart: string;
  periodEnd: string;
  service: string;
  project: string | null;
  cost: number;
  quantity: number;
  unit: string;
}

export interface Deploy {
  project: string;
  target: 'production' | 'preview';
  state: string;
  createdAt: number;
  buildMs: number | null;
}

export interface Line {
  name: string;
  cost: number;
  quantity: number;
  unit: string;
}

export interface CostReport {
  /** Día de facturación del informe (fecha de Los Ángeles, AAAA-MM-DD). */
  day: string;
  periodStart: string;
  periodEnd: string;
  total: number;
  /** Promedio diario de los 7 días anteriores (los que haya). */
  avg7: number;
  services: Line[];
  projects: { name: string; cost: number; avg7: number; top: Line[] }[];
  deploys: { production: number; preview: number; errors: number; avgBuildMin: number | null; byProject: Record<string, number> };
  buildCost: number;
  recommendation: string;
}

/** Los cargos FOCUS vienen como NDJSON (un objeto por línea). Las líneas que no se pueden leer se saltean. */
export function parseCharges(ndjson: string): Charge[] {
  const out: Charge[] = [];
  for (const line of ndjson.split('\n')) {
    if (!line.trim()) continue;
    try {
      const r = JSON.parse(line) as Record<string, unknown>;
      const tags = (r.Tags ?? {}) as Record<string, string>;
      out.push({
        periodStart: String(r.ChargePeriodStart),
        periodEnd: String(r.ChargePeriodEnd),
        service: String(r.ServiceName),
        project: tags.ProjectName ?? null,
        cost: Number(r.BilledCost) || 0,
        quantity: Number(r.ConsumedQuantity) || 0,
        unit: String(r.ConsumedUnit ?? ''),
      });
    } catch {
      /* línea rota: se ignora */
    }
  }
  return out;
}

function sumBy(rows: Charge[], key: (c: Charge) => string): Line[] {
  const map = new Map<string, Line>();
  for (const c of rows) {
    const k = key(c);
    const l = map.get(k) ?? { name: k, cost: 0, quantity: 0, unit: c.unit };
    l.cost += c.cost;
    l.quantity += c.quantity;
    map.set(k, l);
  }
  return [...map.values()].sort((a, b) => b.cost - a.cost);
}

const isBuild = (service: string) => /build/i.test(service);

/**
 * Arma el informe del último día de facturación completo antes de `now`. Devuelve null si todavía no hay ninguno.
 */
export function buildReport(charges: Charge[], deploys: Deploy[], now: Date): CostReport | null {
  const periods = [...new Set(charges.filter((c) => Date.parse(c.periodEnd) <= now.getTime()).map((c) => c.periodStart))].sort();
  const start = periods.at(-1);
  if (!start) return null;
  const day = charges.filter((c) => c.periodStart === start);
  const periodEnd = day[0].periodEnd;
  const before = periods.slice(-8, -1);
  const prev = charges.filter((c) => before.includes(c.periodStart));
  const avg = (rows: Charge[]) => (before.length ? rows.reduce((s, c) => s + c.cost, 0) / before.length : 0);

  const total = day.reduce((s, c) => s + c.cost, 0);
  const services = sumBy(day, (c) => c.service).filter((l) => l.cost >= 0.005);
  const projects = sumBy(day, (c) => c.project ?? '(sin proyecto)')
    .filter((l) => l.cost >= 0.005)
    .map((p) => {
      const rows = day.filter((c) => (c.project ?? '(sin proyecto)') === p.name);
      return {
        name: p.name,
        cost: p.cost,
        avg7: avg(prev.filter((c) => (c.project ?? '(sin proyecto)') === p.name)),
        top: sumBy(rows, (c) => c.service).filter((l) => l.cost >= 0.005).slice(0, 4),
      };
    });

  const from = Date.parse(start);
  const to = Date.parse(periodEnd);
  const inDay = deploys.filter((d) => d.createdAt >= from && d.createdAt < to);
  const built = inDay.filter((d) => d.buildMs != null && d.state === 'READY');
  const byProject: Record<string, number> = {};
  for (const d of inDay) byProject[d.project] = (byProject[d.project] ?? 0) + 1;

  const report: CostReport = {
    day: new Date(from + 12 * 3600_000).toISOString().slice(0, 10),
    periodStart: start,
    periodEnd,
    total,
    avg7: avg(prev),
    services,
    projects,
    deploys: {
      production: inDay.filter((d) => d.target === 'production').length,
      preview: inDay.filter((d) => d.target === 'preview').length,
      errors: inDay.filter((d) => d.state === 'ERROR').length,
      avgBuildMin: built.length ? built.reduce((s, d) => s + (d.buildMs ?? 0), 0) / built.length / 60_000 : null,
      byProject,
    },
    buildCost: day.filter((c) => isBuild(c.service)).reduce((s, c) => s + c.cost, 0),
    recommendation: '',
  };
  report.recommendation = recommend(report);
  return report;
}

const usd = (n: number) => `$${n.toFixed(2)}`;

/** La recomendación con más plata en juego, según lo que pasó ayer. */
export function recommend(r: CostReport): string {
  const builds = r.deploys.production + r.deploys.preview;
  const perBuild = builds ? r.buildCost / builds : 0;
  const buildShare = r.total ? r.buildCost / r.total : 0;
  if (r.deploys.production > 14 && r.buildCost > 5) {
    return `Hubo ${r.deploys.production} builds de producción (${usd(r.buildCost)} en builds, ~${usd(perBuild)} cada uno). Con la tanda cada 2 horas no deberían pasar de 12: revisá que vercel.json ya no construya cada push a main (docs/deploys.md).`;
  }
  if (r.deploys.preview > 0 && perBuild * r.deploys.preview > 1) {
    return `Hubo ${r.deploys.preview} builds de preview (~${usd(perBuild * r.deploys.preview)}). Alguna rama sigue desplegando: mirá git.deploymentEnabled en vercel.json.`;
  }
  if (buildShare > 0.5 && r.buildCost > 3) {
    return `Los builds siguen siendo el ${Math.round(buildShare * 100)} % del gasto (~${usd(perBuild)} cada uno${r.deploys.avgBuildMin ? `, ${r.deploys.avgBuildMin.toFixed(1)} min` : ''}). Próximo paso: build más chico (máquina de build fija en vez de elástica) o construir en GitHub Actions y subir el resultado (vercel deploy --prebuilt).`;
  }
  const top = r.services[0];
  if (!top) return 'Sin gasto ayer.';
  const owner = r.projects.find((p) => p.top.some((l) => l.name === top.name));
  const jump = r.avg7 > 0 && r.total > 1.5 * r.avg7 ? ` El total subió ${Math.round((r.total / r.avg7 - 1) * 100)} % contra el promedio de 7 días.` : '';
  return `Lo que más pesó: ${top.name} (${usd(top.cost)}${owner ? `, sobre todo ${owner.name}` : ''}).${jump}`;
}

function trend(total: number, avg7: number): string {
  if (!avg7) return 'sin días anteriores para comparar';
  const pct = Math.round((total / avg7 - 1) * 100);
  return `${pct >= 0 ? '+' : ''}${pct} % contra el promedio de 7 días (${usd(avg7)})`;
}

function qty(l: Line): string {
  if (!l.quantity) return '';
  const n = l.quantity >= 1000 ? `${(l.quantity / 1000).toFixed(1)}K` : l.quantity >= 10 ? l.quantity.toFixed(0) : l.quantity.toFixed(2);
  return `${n} ${l.unit}`;
}

export function renderReport(r: CostReport): { subject: string; text: string; html: string } {
  const subject = `Vercel ${r.day}: ${usd(r.total)} (${trend(r.total, r.avg7).split(' contra')[0]})`;
  const d = r.deploys;
  const deployLine = `Deploys: ${d.production} de producción, ${d.preview} de preview${d.errors ? `, ${d.errors} con error` : ''}${d.avgBuildMin ? `; build promedio ${d.avgBuildMin.toFixed(1)} min` : ''}.`;
  const text = [
    `Gasto en Vercel del ${r.day} (día de facturación, hora de Los Ángeles): ${usd(r.total)}, ${trend(r.total, r.avg7)}.`,
    '',
    `Recomendación: ${r.recommendation}`,
    '',
    'Por servicio:',
    ...r.services.slice(0, 10).map((l) => `  ${l.name}: ${usd(l.cost)}${qty(l) ? ` (${qty(l)})` : ''}`),
    '',
    'Por proyecto:',
    ...r.projects.map((p) => `  ${p.name}: ${usd(p.cost)} (7 días: ${usd(p.avg7)}/día) · ${p.top.map((l) => `${l.name} ${usd(l.cost)}`).join(', ')}`),
    '',
    deployLine,
    '',
    'El costo por ruta pide Observability Plus (apagado): no está en el informe.',
  ].join('\n');

  const row = (cells: string[]) => `<tr>${cells.map((c, i) => `<td style="padding:4px 12px 4px 0;${i ? 'text-align:right;' : ''}">${c}</td>`).join('')}</tr>`;
  const html = `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:14px;color:#111;max-width:640px">
<p><strong>${usd(r.total)}</strong> el ${escapeHtml(r.day)} (día de facturación, hora de Los Ángeles), ${escapeHtml(trend(r.total, r.avg7))}.</p>
<p><strong>Recomendación:</strong> ${escapeHtml(r.recommendation)}</p>
<h3 style="font-size:14px;margin:16px 0 4px">Por servicio</h3>
<table style="border-collapse:collapse">${r.services.slice(0, 10).map((l) => row([escapeHtml(l.name), usd(l.cost), escapeHtml(qty(l))])).join('')}</table>
<h3 style="font-size:14px;margin:16px 0 4px">Por proyecto</h3>
<table style="border-collapse:collapse">${r.projects.map((p) => row([escapeHtml(p.name), usd(p.cost), `7 días: ${usd(p.avg7)}/día`, escapeHtml(p.top.map((l) => `${l.name} ${usd(l.cost)}`).join(', '))])).join('')}</table>
<p>${escapeHtml(deployLine)}</p>
<p style="color:#666">El costo por ruta pide Observability Plus (apagado): no está en el informe.</p>
</div>`;
  return { subject, text, html };
}

// ---------- Red (Vercel) ----------

const API = 'https://api.vercel.com';

async function vercelGet(token: string, path: string): Promise<Response> {
  const res = await fetch(`${API}${path}`, { headers: { authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(20_000) });
  if (!res.ok) throw new Error(`vercel ${path.split('?')[0]}: ${res.status}`);
  return res;
}

/** El team del token: VERCEL_USAGE_TEAM_ID, o el team por defecto de la cuenta. */
export async function resolveTeam(token: string, explicit?: string): Promise<string> {
  if (explicit) return explicit;
  const { user } = (await (await vercelGet(token, '/v2/user')).json()) as { user?: { defaultTeamId?: string } };
  if (!user?.defaultTeamId) throw new Error('vercel: sin team (VERCEL_USAGE_TEAM_ID)');
  return user.defaultTeamId;
}

export async function fetchCharges(token: string, teamId: string, from: Date, to: Date): Promise<Charge[]> {
  const q = new URLSearchParams({ teamId, from: from.toISOString(), to: to.toISOString() });
  return parseCharges(await (await vercelGet(token, `/v1/billing/charges?${q}`)).text());
}

/** Deploys de todos los proyectos del team creados entre `from` y `to` (hasta 1000). */
export async function fetchDeploys(token: string, teamId: string, from: Date, to: Date): Promise<Deploy[]> {
  const out: Deploy[] = [];
  let until = to.getTime();
  for (let page = 0; page < 10; page++) {
    const q = new URLSearchParams({ teamId, limit: '100', since: String(from.getTime()), until: String(until) });
    const body = (await (await vercelGet(token, `/v6/deployments?${q}`)).json()) as {
      deployments?: { name: string; target?: string | null; state?: string; created: number; buildingAt?: number; ready?: number }[];
      pagination?: { next?: number | null };
    };
    for (const d of body.deployments ?? []) {
      out.push({
        project: d.name,
        target: d.target === 'production' ? 'production' : 'preview',
        state: d.state ?? '',
        createdAt: d.created,
        buildMs: d.buildingAt && d.ready ? d.ready - d.buildingAt : null,
      });
    }
    const next = body.pagination?.next;
    if (!next || next >= until) break;
    until = next;
  }
  return out;
}
