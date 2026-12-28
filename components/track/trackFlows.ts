'use client';

import type { CommandAction } from '@/lib/cmdk-context';
import type { TrackIssueWithStatus } from '@/lib/track-data';
import { pushNotice } from './trackUndo';

/**
 * ⌘K › Run flow…: corre un flow de Flow sobre los issues elegidos (la
 * selección, la fila activa o el issue abierto), como los Loops de Linear.
 * La acción solo aparece para quien puede correr flows: se pregunta una vez
 * por carga de página (prefetchFlowAccess) y la lista de flows se pide fresca
 * al abrir la página de la paleta.
 */

export interface RunnableFlowOption {
  id: string;
  name: string;
  trigger: 'manual' | 'issue.created' | 'issue.updated';
}

/** Evento de ventana después de lanzar corridas (el issue abierto las lista sin recargar). */
export const FLOW_RUNS_EVENT = 'track:flow-runs';

type T = (key: string, values?: Record<string, string | number>) => string;

let canRun: boolean | null = null;
let asking: Promise<void> | null = null;

async function fetchFlows(): Promise<{ canRun: boolean; flows: RunnableFlowOption[] } | null> {
  const res = await fetch('/api/track/flows').catch(() => null);
  if (!res?.ok) return null;
  return (await res.json().catch(() => null)) as { canRun: boolean; flows: RunnableFlowOption[] } | null;
}

/** Pregunta (una vez) si la persona puede correr flows; la acción aparece cuando vuelve. */
export function prefetchFlowAccess(): void {
  if (canRun !== null || asking) return;
  asking = fetchFlows()
    .then((r) => {
      if (r) canRun = r.canRun;
    })
    .finally(() => {
      asking = null;
    });
}

/** Para los tests: vuelve a preguntar. */
export function resetFlowAccess(): void {
  canRun = null;
  asking = null;
}

/** Filtra por nombre (sin distinguir mayúsculas ni acentos). */
export function matchFlows(flows: RunnableFlowOption[], query: string): RunnableFlowOption[] {
  const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
  const needle = fold(query.trim());
  return needle ? flows.filter((f) => fold(f.name).includes(needle)) : flows;
}

/** Texto del aviso después de correr: cuántos arrancaron, y si alguno quedó afuera. */
export function runNotice(
  t: T,
  name: string,
  res: { started: number; skipped: number; rateLimited: boolean } | null,
): string {
  if (!res) return t('runFlowError');
  if (res.rateLimited && res.started === 0) return t('runFlowLimited');
  const base = t('runFlowStarted', { name, count: res.started });
  if (res.rateLimited) return `${base} ${t('runFlowLimitedSome')}`;
  if (res.skipped > 0) return `${base} ${t('runFlowSkipped', { count: res.skipped })}`;
  return base;
}

async function runOn(flow: RunnableFlowOption, targets: TrackIssueWithStatus[], t: T): Promise<void> {
  const res = await fetch('/api/track/flows', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ flowId: flow.id, issueIds: targets.map((i) => i.id).slice(0, 50) }),
  }).catch(() => null);
  if (res?.status === 429) {
    pushNotice(t('runFlowLimited'));
    return;
  }
  const body = res?.ok ? ((await res.json().catch(() => null)) as { started: number; skipped: number; rateLimited: boolean } | null) : null;
  pushNotice(runNotice(t, flow.name, body));
  if (body?.started) window.dispatchEvent(new Event(FLOW_RUNS_EVENT));
}

/** La acción de la paleta, o null si la persona no puede correr flows (o todavía no se sabe). */
export function runFlowAction(targets: TrackIssueWithStatus[], t: T): CommandAction | null {
  if (canRun !== true || targets.length === 0 || targets.some((i) => i.id === 'draft')) return null;
  const tooMany = targets.length > 50;
  return {
    id: 'run-flow',
    label: targets.length > 1 ? t('runFlowMany', { count: Math.min(targets.length, 50) }) : t('runFlow'),
    keywords: 'flow loop automation automatización automação run correr rodar ejecutar executar',
    placeholder: t('searchFlow'),
    icon: { kind: 'glyph', name: 'flow' },
    children: () => [],
    load: async (q) => {
      const r = await fetchFlows();
      if (!r) return [{ id: 'run-flow:error', label: t('runFlowLoadError'), run: () => undefined }];
      canRun = r.canRun;
      const hits = matchFlows(r.flows, q);
      if (!r.flows.length) {
        return [
          {
            id: 'run-flow:new',
            label: t('runFlowNone'),
            icon: { kind: 'glyph', name: 'plus' },
            run: () => {
              window.location.assign('/app/flow');
            },
          },
        ];
      }
      return hits.map((f) => ({
        id: `run-flow:${f.id}`,
        label: f.name,
        meta: t(f.trigger === 'manual' ? 'runFlowManual' : f.trigger === 'issue.created' ? 'runFlowOnCreated' : 'runFlowOnUpdated'),
        keywords: f.trigger,
        icon: { kind: 'glyph' as const, name: 'flow' as const },
        run: () => void runOn(f, tooMany ? targets.slice(0, 50) : targets, t),
      }));
    },
  };
}
