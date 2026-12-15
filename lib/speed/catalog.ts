/**
 * Velocidad: qué se mide y cuánto puede tardar (docs/perf-budgets.md). Lo publica la sección "Velocidad" de
 * status.zerosoft.ai. Solo nombres de interacción, nunca rutas con ids: cada métrica es un balde fijo.
 *
 * - server: lo que tarda el servidor en armar la respuesta (desde que llega el pedido hasta que sale).
 * - rum: lo que ve la persona en el navegador (Performance API), por separado en celular y en computadora.
 */
export type SpeedApp = 'lines' | 'inbox' | 'shell';
export type SpeedKind = 'server' | 'rum';
export type SpeedDevice = 'mobile' | 'desktop';

export interface SpeedMetric {
  id: string;
  app: SpeedApp;
  kind: SpeedKind;
  /** Presupuesto del p75 en ms (rum: computadora). */
  budget: number;
  /** Presupuesto del p75 en celular (rum). */
  budgetMobile?: number;
}

export const SPEED_METRICS: readonly SpeedMetric[] = [
  // Servidor: Lines
  { id: 'lines.list', app: 'lines', kind: 'server', budget: 300 },
  { id: 'lines.open', app: 'lines', kind: 'server', budget: 200 },
  { id: 'lines.poll', app: 'lines', kind: 'server', budget: 150 },
  { id: 'lines.send', app: 'lines', kind: 'server', budget: 800 },
  { id: 'lines.folders', app: 'lines', kind: 'server', budget: 200 },
  // Servidor: Inbox
  { id: 'inbox.list', app: 'inbox', kind: 'server', budget: 300 },
  { id: 'inbox.open', app: 'inbox', kind: 'server', budget: 200 },
  { id: 'inbox.state', app: 'inbox', kind: 'server', budget: 200 },
  { id: 'inbox.send', app: 'inbox', kind: 'server', budget: 800 },
  // Lo que ve la persona: Lines
  { id: 'lines.rum.list', app: 'lines', kind: 'rum', budget: 1500, budgetMobile: 2500 },
  { id: 'lines.rum.open', app: 'lines', kind: 'rum', budget: 300, budgetMobile: 500 },
  { id: 'lines.rum.send', app: 'lines', kind: 'rum', budget: 100, budgetMobile: 150 },
  { id: 'lines.rum.inp', app: 'lines', kind: 'rum', budget: 200, budgetMobile: 300 },
  // Lo que ve la persona: Inbox
  { id: 'inbox.rum.list', app: 'inbox', kind: 'rum', budget: 1500, budgetMobile: 2500 },
  { id: 'inbox.rum.open', app: 'inbox', kind: 'rum', budget: 300, budgetMobile: 500 },
  { id: 'inbox.rum.send', app: 'inbox', kind: 'rum', budget: 100, budgetMobile: 150 },
  { id: 'inbox.rum.inp', app: 'inbox', kind: 'rum', budget: 200, budgetMobile: 300 },
  // Lo que ve la persona: el marco de la app (cualquier app)
  { id: 'shell.rum.ttfb', app: 'shell', kind: 'rum', budget: 600, budgetMobile: 900 },
  { id: 'shell.rum.fcp', app: 'shell', kind: 'rum', budget: 1200, budgetMobile: 2000 },
] as const;

const BY_ID = new Map(SPEED_METRICS.map((m) => [m.id, m]));

export function speedMetric(id: string): SpeedMetric | undefined {
  return BY_ID.get(id);
}

/** Las de lo que ve la persona que el navegador puede mandar (sin el prefijo de la app ni el dispositivo). */
export const RUM_IDS = SPEED_METRICS.filter((m) => m.kind === 'rum').map((m) => m.id);

/** Clave guardada: server -> el id; rum -> id + ':m' (celular) o ':d' (computadora). */
export function speedKey(id: string, device?: SpeedDevice): string {
  const m = BY_ID.get(id);
  if (!m) throw new Error(`unknown speed metric ${id}`);
  return m.kind === 'rum' ? `${id}:${device === 'mobile' ? 'm' : 'd'}` : id;
}

export function parseSpeedKey(key: string): { metric: SpeedMetric; device?: SpeedDevice } | null {
  const [id, dev] = key.split(':');
  const metric = BY_ID.get(id);
  if (!metric) return null;
  if (metric.kind === 'server') return dev === undefined ? { metric } : null;
  if (dev === 'm') return { metric, device: 'mobile' };
  if (dev === 'd') return { metric, device: 'desktop' };
  return null;
}

export function budgetFor(m: SpeedMetric, device?: SpeedDevice): number {
  return device === 'mobile' ? (m.budgetMobile ?? m.budget) : m.budget;
}
