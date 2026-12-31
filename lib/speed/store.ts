/**
 * Velocidad pública (sección "Velocidad" de status.zerosoft.ai): de los últimos 30 días guardados (speed_days,
 * una fila por día) arma p50/p75/p95 por métrica y dispositivo, contra su presupuesto, con la tendencia diaria del
 * p75. Solo números agregados y nombres del catálogo: nada que identifique a nadie. Server-only.
 */
import { getDb } from '../db';
import { budgetFor, parseSpeedKey, SPEED_METRICS, type SpeedApp, type SpeedDevice, type SpeedKind } from './catalog';
import { countOf, emptyHist, mergeInto, percentile, type Hist } from './hist';
import { dayOf, parseDay } from './collector';

export const TREND_DAYS = 30;
/** Menos mediciones que esto no se publican (un número de pocas mediciones no dice nada y podría delatar uso). */
export const MIN_SAMPLES = 20;

export interface SpeedStats {
  p50: number;
  p75: number;
  p95: number;
  n: number;
}

export interface PublicSpeedRow {
  id: string;
  app: SpeedApp;
  kind: SpeedKind;
  device: SpeedDevice | null;
  budget: number;
  /** Últimos 7 días. */
  week: SpeedStats | null;
  /** Hoy (UTC). */
  today: SpeedStats | null;
  /** p75 de cada uno de los últimos 30 días (del más viejo a hoy); null sin mediciones suficientes. */
  trend: Array<number | null>;
}

export interface PublicSpeed {
  generatedAt: string;
  rows: PublicSpeedRow[];
}

export function statsOf(h: Hist | undefined, min = MIN_SAMPLES): SpeedStats | null {
  if (!h) return null;
  const n = countOf(h);
  if (n < min) return null;
  return { p50: percentile(h, 0.5)!, p75: percentile(h, 0.75)!, p95: percentile(h, 0.95)!, n };
}

/** Arma lo público a partir de los días guardados (día UTC -> JSON). Puro: lo prueban los tests. */
export function buildPublicSpeed(days: Array<{ day: number; data: unknown }>, now = Date.now()): PublicSpeed {
  const today = dayOf(now);
  const parsed = new Map(days.map((d) => [Number(d.day), parseDay(d.data)]));
  const rows: PublicSpeedRow[] = [];
  for (const m of SPEED_METRICS) {
    const devices: Array<SpeedDevice | null> = m.kind === 'rum' ? ['mobile', 'desktop'] : [null];
    for (const device of devices) {
      const key = m.kind === 'rum' ? `${m.id}:${device === 'mobile' ? 'm' : 'd'}` : m.id;
      if (!parseSpeedKey(key)) continue;
      const week = emptyHist();
      const trend: Array<number | null> = [];
      for (let d = today - TREND_DAYS + 1; d <= today; d++) {
        const h = parsed.get(d)?.[key];
        if (h && d > today - 7) mergeInto(week, h);
        trend.push(statsOf(h)?.p75 ?? null);
      }
      rows.push({
        id: m.id,
        app: m.app,
        kind: m.kind,
        device,
        budget: budgetFor(m, device ?? undefined),
        week: statsOf(week),
        today: statsOf(parsed.get(today)?.[key]),
        trend,
      });
    }
  }
  return { generatedAt: new Date(now).toISOString(), rows };
}

/** Lo que lee la página: hasta 30 filas (una por día). */
export async function publicSpeed(now = Date.now()): Promise<PublicSpeed> {
  const from = dayOf(now) - TREND_DAYS + 1;
  const days = (await getDb().prepare('SELECT day, data FROM speed_days WHERE day >= ? ORDER BY day').all(from)) as Array<{ day: number; data: string }>;
  return buildPublicSpeed(days, now);
}
