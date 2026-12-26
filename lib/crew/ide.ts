/**
 * Crew: el árbol de paneles de un workspace (lógica pura, la usan el cliente y los tests).
 *
 * Como en Orca, cada workspace tiene su propio árbol: hojas con pestañas (agente, terminal, cambios, pull request) y
 * divisiones a lo ancho (`row`) o a lo alto (`col`). Arrastrar una pestaña al borde de un panel lo divide; al centro,
 * la mueve. El árbol se guarda por workspace en el navegador (localStorage): cero escrituras en la base.
 */

import { isSessionId } from './chat';

export const TAB_KINDS = ['agent', 'terminal', 'changes', 'pr', 'preview', 'chat', 'files'] as const;
export type TabKind = (typeof TAB_KINDS)[number];

export interface IdeTab {
  id: string;
  kind: TabKind;
  /** Pestaña de agente que retoma una sesión guardada del agente (su UUID), abierta desde el chat. */
  resume?: string;
}

export interface IdeLeaf {
  type: 'leaf';
  id: string;
  tabs: IdeTab[];
  active: string;
}

export interface IdeSplit {
  type: 'split';
  id: string;
  /** row: lado a lado; col: uno arriba del otro. */
  dir: 'row' | 'col';
  /** Lo que ocupa el primero, de 0,15 a 0,85. */
  ratio: number;
  a: IdePane;
  b: IdePane;
}

export type IdePane = IdeLeaf | IdeSplit;

export interface IdeLayout {
  root: IdePane;
  /** La hoja con el foco (donde se abren las pestañas nuevas). */
  focus: string;
}

export type DropEdge = 'center' | 'left' | 'right' | 'top' | 'bottom';

/** Hasta cuántas pestañas y hojas por workspace (un árbol guardado más grande se descarta). */
export const IDE_LIMITS = { tabs: 12, leaves: 6, depth: 5 } as const;

let seq = 0;
/** Ids cortos y únicos en la página (sirven de nombre de sesión de terminal, así que solo [a-z0-9]). */
export function newId(prefix: string): string {
  seq += 1;
  return `${prefix}${Date.now().toString(36)}${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

/** Ids que se guardan y viajan al servidor como nombre de sesión: cortos y sin nada raro. */
export function isPaneId(v: unknown): v is string {
  return typeof v === 'string' && /^[a-z][a-z0-9]{1,39}$/.test(v);
}

export function tab(kind: TabKind): IdeTab {
  const prefix = { agent: 'a', terminal: 't', changes: 'c', pr: 'p', preview: 'v', chat: 'h', files: 'f' } as const;
  return { id: newId(prefix[kind]), kind };
}

/** El árbol de un workspace nuevo: el agente (o una terminal si se eligió "solo terminal") en un solo panel. */
export function defaultLayout(first: 'agent' | 'terminal' = 'agent'): IdeLayout {
  const t = tab(first);
  const leaf: IdeLeaf = { type: 'leaf', id: newId('l'), tabs: [t], active: t.id };
  return { root: leaf, focus: leaf.id };
}

export function leaves(p: IdePane): IdeLeaf[] {
  return p.type === 'leaf' ? [p] : [...leaves(p.a), ...leaves(p.b)];
}

export function allTabs(l: IdeLayout): IdeTab[] {
  return leaves(l.root).flatMap((x) => x.tabs);
}

export function findLeaf(l: IdeLayout, leafId: string): IdeLeaf | undefined {
  return leaves(l.root).find((x) => x.id === leafId);
}

export function leafOfTab(l: IdeLayout, tabId: string): IdeLeaf | undefined {
  return leaves(l.root).find((x) => x.tabs.some((t) => t.id === tabId));
}

function mapPane(p: IdePane, fn: (leaf: IdeLeaf) => IdePane | null): IdePane | null {
  if (p.type === 'leaf') return fn(p);
  const a = mapPane(p.a, fn);
  const b = mapPane(p.b, fn);
  // Una división que se queda sin un lado colapsa en el otro.
  if (!a && !b) return null;
  if (!a) return b;
  if (!b) return a;
  return a === p.a && b === p.b ? p : { ...p, a, b };
}

function withRoot(l: IdeLayout, root: IdePane | null, focus?: string): IdeLayout {
  if (!root) return defaultLayout('terminal');
  const ids = leaves(root).map((x) => x.id);
  const f = focus && ids.includes(focus) ? focus : ids.includes(l.focus) ? l.focus : ids[0];
  return { root, focus: f };
}

/** Abre una pestaña en la hoja con el foco (o en `leafId`) y la deja activa. */
export function addTab(l: IdeLayout, t: IdeTab, leafId = l.focus): IdeLayout {
  if (allTabs(l).length >= IDE_LIMITS.tabs) return l;
  const target = findLeaf(l, leafId) ? leafId : leaves(l.root)[0].id;
  const root = mapPane(l.root, (x) => (x.id === target ? { ...x, tabs: [...x.tabs, t], active: t.id } : x));
  return withRoot(l, root, target);
}

export function activateTab(l: IdeLayout, tabId: string): IdeLayout {
  const leaf = leafOfTab(l, tabId);
  if (!leaf) return l;
  const root = mapPane(l.root, (x) => (x.id === leaf.id ? { ...x, active: tabId } : x));
  return withRoot(l, root, leaf.id);
}

export function focusLeaf(l: IdeLayout, leafId: string): IdeLayout {
  return findLeaf(l, leafId) && l.focus !== leafId ? { ...l, focus: leafId } : l;
}

function dropTab(leaf: IdeLeaf, tabId: string): IdeLeaf | null {
  const i = leaf.tabs.findIndex((t) => t.id === tabId);
  if (i < 0) return leaf;
  const tabs = leaf.tabs.filter((t) => t.id !== tabId);
  if (!tabs.length) return null;
  const active = leaf.active === tabId ? tabs[Math.min(i, tabs.length - 1)].id : leaf.active;
  return { ...leaf, tabs, active };
}

/** Cierra una pestaña; un panel que se queda vacío desaparece. El último panel vacío deja una terminal. */
export function closeTab(l: IdeLayout, tabId: string): IdeLayout {
  const root = mapPane(l.root, (x) => dropTab(x, tabId));
  return withRoot(l, root);
}

/** La pestaña siguiente (o anterior) del panel con el foco, en ronda. */
export function cycleTab(l: IdeLayout, step: 1 | -1): IdeLayout {
  const leaf = findLeaf(l, l.focus);
  if (!leaf || leaf.tabs.length < 2) return l;
  const i = leaf.tabs.findIndex((t) => t.id === leaf.active);
  const next = leaf.tabs[(i + step + leaf.tabs.length) % leaf.tabs.length];
  return activateTab(l, next.id);
}

/** El panel siguiente (o anterior) en el orden del árbol. */
export function cycleLeaf(l: IdeLayout, step: 1 | -1): IdeLayout {
  const all = leaves(l.root);
  if (all.length < 2) return l;
  const i = all.findIndex((x) => x.id === l.focus);
  return { ...l, focus: all[(i + step + all.length) % all.length].id };
}

function depth(p: IdePane): number {
  return p.type === 'leaf' ? 1 : 1 + Math.max(depth(p.a), depth(p.b));
}

/**
 * Mueve una pestaña a otro panel. Al centro, se suma a sus pestañas; a un borde, ese panel se divide y la pestaña
 * queda sola del lado del borde. Mover la única pestaña de un panel a su propio borde no hace nada.
 */
export function moveTab(l: IdeLayout, tabId: string, targetLeaf: string, edge: DropEdge): IdeLayout {
  const from = leafOfTab(l, tabId);
  const to = findLeaf(l, targetLeaf);
  if (!from || !to) return l;
  const moving = from.tabs.find((t) => t.id === tabId)!;
  if (edge === 'center') {
    if (from.id === to.id) return activateTab(l, tabId);
    const root = mapPane(l.root, (x) => (x.id === from.id ? dropTab(x, tabId) : x.id === to.id ? { ...x, tabs: [...x.tabs, moving], active: moving.id } : x));
    return withRoot(l, root, to.id);
  }
  if (from.id === to.id && from.tabs.length === 1) return l;
  if (leaves(l.root).length >= IDE_LIMITS.leaves || depth(l.root) >= IDE_LIMITS.depth) return l;
  const fresh: IdeLeaf = { type: 'leaf', id: newId('l'), tabs: [moving], active: moving.id };
  const dir: IdeSplit['dir'] = edge === 'left' || edge === 'right' ? 'row' : 'col';
  const first = edge === 'left' || edge === 'top';
  // Primero se saca la pestaña de donde estaba, después se divide el panel de destino (que puede ser el mismo).
  const without = mapPane(l.root, (x) => (x.id === from.id ? dropTab(x, tabId) : x));
  if (!without) return l;
  const root = mapPane(without, (x) =>
    x.id === to.id ? ({ type: 'split', id: newId('s'), dir, ratio: 0.5, a: first ? fresh : x, b: first ? x : fresh } satisfies IdeSplit) : x,
  );
  return withRoot(l, root, fresh.id);
}

/** Divide el panel con el foco: la pestaña nueva queda a la derecha (row) o abajo (col). */
export function splitWith(l: IdeLayout, t: IdeTab, dir: IdeSplit['dir'], leafId = l.focus): IdeLayout {
  const added = addTab(l, t, leafId);
  if (added === l) return l;
  return moveTab(added, t.id, findLeaf(added, leafId) ? leafId : added.focus, dir === 'row' ? 'right' : 'bottom');
}

export function setRatio(l: IdeLayout, splitId: string, ratio: number): IdeLayout {
  const r = Math.min(0.85, Math.max(0.15, Number.isFinite(ratio) ? ratio : 0.5));
  const walk = (p: IdePane): IdePane => (p.type === 'leaf' ? p : p.id === splitId ? { ...p, ratio: r } : { ...p, a: walk(p.a), b: walk(p.b) });
  return { ...l, root: walk(l.root) };
}

/** Un árbol leído de localStorage: si algo no cierra (versión vieja, editado a mano), null y se arranca de nuevo. */
export function parseLayout(raw: unknown): IdeLayout | null {
  if (!raw || typeof raw !== 'object') return null;
  const seen = new Set<string>();
  let tabs = 0;
  const pane = (p: unknown, d: number): IdePane | null => {
    if (!p || typeof p !== 'object' || d > IDE_LIMITS.depth) return null;
    const o = p as Record<string, unknown>;
    if (!isPaneId(o.id) || seen.has(o.id)) return null;
    seen.add(o.id);
    if (o.type === 'leaf') {
      if (!Array.isArray(o.tabs) || !o.tabs.length) return null;
      const list: IdeTab[] = [];
      for (const t of o.tabs) {
        const x = t as Record<string, unknown>;
        if (!x || !isPaneId(x.id) || seen.has(x.id) || !(TAB_KINDS as readonly string[]).includes(x.kind as string)) return null;
        seen.add(x.id);
        list.push(x.kind === 'agent' && isSessionId(x.resume) ? { id: x.id, kind: 'agent', resume: x.resume } : { id: x.id, kind: x.kind as TabKind });
      }
      tabs += list.length;
      const active = list.some((t) => t.id === o.active) ? (o.active as string) : list[0].id;
      return { type: 'leaf', id: o.id, tabs: list, active };
    }
    if (o.type === 'split' && (o.dir === 'row' || o.dir === 'col')) {
      const a = pane(o.a, d + 1);
      const b = pane(o.b, d + 1);
      if (!a || !b) return null;
      const ratio = typeof o.ratio === 'number' ? Math.min(0.85, Math.max(0.15, o.ratio)) : 0.5;
      return { type: 'split', id: o.id, dir: o.dir, ratio, a, b };
    }
    return null;
  };
  const r = raw as Record<string, unknown>;
  const root = pane(r.root, 1);
  if (!root || tabs > IDE_LIMITS.tabs || leaves(root).length > IDE_LIMITS.leaves) return null;
  const ids = leaves(root).map((x) => x.id);
  return { root, focus: typeof r.focus === 'string' && ids.includes(r.focus) ? r.focus : ids[0] };
}

// ---------- Actividad de una terminal ----------

/** working: imprimió hace poco; waiting: se quedó quieta después de trabajar (te espera); idle: nada todavía; done: salió. */
export type Activity = 'idle' | 'working' | 'waiting' | 'done';

/** Cuánto tiene que estar quieta una terminal que venía imprimiendo para contar como "te espera". */
export const QUIET_MS = 2500;

/**
 * La actividad de un workspace a partir de sus terminales: trabajando si alguna trabaja, te espera si alguna espera,
 * terminado si todas salieron. Orca lo saca de los hooks del agente; acá, de la salida de la terminal.
 */
export function workspaceActivity(list: readonly Activity[]): Activity {
  if (list.includes('working')) return 'working';
  if (list.includes('waiting')) return 'waiting';
  if (list.length && list.every((a) => a === 'done')) return 'done';
  return 'idle';
}

/** Texto pegado en una terminal como pegado entre corchetes (el agente lo toma como un bloque, no línea por línea). */
export function bracketedPaste(text: string): string {
  // Sin la secuencia de cierre adentro: no se puede "salir" del pegado desde el texto.
  const clean = text.replace(/\x1b\[20[01]~/g, '').replace(/\r\n?/g, '\n');
  return `\x1b[200~${clean}\x1b[201~`;
}
