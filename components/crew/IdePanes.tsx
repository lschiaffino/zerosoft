'use client';

import { useRef, useState, type DragEvent, type KeyboardEvent, type PointerEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { ContextMenu, type ContextMenuAnchor, type ContextMenuItem } from '@/components/ui/ContextMenu';
import { leaves, type Activity, type DropEdge, type IdeLayout, type IdeLeaf, type IdePane, type IdeTab, type TabKind } from '@/lib/crew/ide';

const DRAG_TYPE = 'application/x-crew-tab';

/** Dónde cae lo que se arrastra sobre un panel: los bordes (un cuarto de cada lado) dividen, el centro suma la pestaña. */
export function edgeAt(rect: { left: number; top: number; width: number; height: number }, x: number, y: number): DropEdge {
  const fx = (x - rect.left) / Math.max(1, rect.width);
  const fy = (y - rect.top) / Math.max(1, rect.height);
  const d = { left: fx, right: 1 - fx, top: fy, bottom: 1 - fy } as const;
  const [edge, dist] = (Object.entries(d) as Array<[Exclude<DropEdge, 'center'>, number]>).sort((a, b) => a[1] - b[1])[0];
  return dist < 0.25 ? edge : 'center';
}

export interface PaneActions {
  activate: (tabId: string) => void;
  close: (tabId: string) => void;
  focusLeaf: (leafId: string) => void;
  move: (tabId: string, leafId: string, edge: DropEdge) => void;
  ratio: (splitId: string, r: number) => void;
  add: (kind: TabKind, leafId: string) => void;
}

/** El árbol de paneles de un workspace. `only`: en el teléfono, solo la hoja con el foco. */
export default function IdePanes({
  layout,
  labelOf,
  activity,
  render,
  actions,
  only,
  canSplit,
}: {
  layout: IdeLayout;
  labelOf: (t: IdeTab) => string;
  activity: Record<string, Activity>;
  render: (t: IdeTab, visible: boolean) => ReactNode;
  actions: PaneActions;
  only?: string;
  canSplit: boolean;
}) {
  if (only) {
    // Teléfono: un panel a la vez; las otras hojas quedan montadas y ocultas (sus terminales siguen vivas).
    return (
      <div className="cw-panes">
        {leaves(layout.root).map((l) => (
          <Leaf key={l.id} leaf={l} hidden={l.id !== only} focused labelOf={labelOf} activity={activity} render={render} actions={actions} canSplit={false} />
        ))}
      </div>
    );
  }
  return (
    <div className="cw-panes">
      <Pane pane={layout.root} focus={layout.focus} labelOf={labelOf} activity={activity} render={render} actions={actions} canSplit={canSplit} />
    </div>
  );
}

function Pane(props: {
  pane: IdePane;
  focus: string;
  labelOf: (t: IdeTab) => string;
  activity: Record<string, Activity>;
  render: (t: IdeTab, visible: boolean) => ReactNode;
  actions: PaneActions;
  canSplit: boolean;
}) {
  const { pane } = props;
  if (pane.type === 'leaf') return <Leaf {...props} leaf={pane} focused={pane.id === props.focus} />;
  return (
    <Split id={pane.id} dir={pane.dir} ratio={pane.ratio} onRatio={(r) => props.actions.ratio(pane.id, r)}>
      <Pane {...props} pane={pane.a} />
      <Pane {...props} pane={pane.b} />
    </Split>
  );
}

function Split({ id, dir, ratio, onRatio, children }: { id: string; dir: 'row' | 'col'; ratio: number; onRatio: (r: number) => void; children: [ReactNode, ReactNode] }) {
  const t = useTranslations('crew.ide');
  const box = useRef<HTMLDivElement>(null);
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const el = box.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    onRatio(dir === 'row' ? (e.clientX - r.left) / r.width : (e.clientY - r.top) / r.height);
  };
  const key = (e: KeyboardEvent<HTMLDivElement>) => {
    const back = dir === 'row' ? 'ArrowLeft' : 'ArrowUp';
    const fwd = dir === 'row' ? 'ArrowRight' : 'ArrowDown';
    const step = e.shiftKey ? 0.1 : 0.03;
    if (e.key === back) onRatio(ratio - step);
    else if (e.key === fwd) onRatio(ratio + step);
    else if (e.key === 'Home') onRatio(0.15);
    else if (e.key === 'End') onRatio(0.85);
    else if (e.key === 'Enter') onRatio(0.5);
    else return;
    e.preventDefault();
  };
  return (
    <div ref={box} className="cw-split" data-dir={dir} data-split={id} style={{ ['--r' as string]: String(ratio) }}>
      <div className="cw-split-a">{children[0]}</div>
      <div
        className="cw-divider"
        role="separator"
        tabIndex={0}
        aria-orientation={dir === 'row' ? 'vertical' : 'horizontal'}
        aria-valuenow={Math.round(ratio * 100)}
        aria-valuemin={15}
        aria-valuemax={85}
        aria-label={t('resize')}
        data-testid="crew-divider"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          e.preventDefault();
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e);
        }}
        onDoubleClick={() => onRatio(0.5)}
        onKeyDown={key}
      />
      <div className="cw-split-b">{children[1]}</div>
    </div>
  );
}

function Leaf({
  leaf,
  focused,
  hidden,
  labelOf,
  activity,
  render,
  actions,
  canSplit,
}: {
  leaf: IdeLeaf;
  focused: boolean;
  hidden?: boolean;
  labelOf: (t: IdeTab) => string;
  activity: Record<string, Activity>;
  render: (t: IdeTab, visible: boolean) => ReactNode;
  actions: PaneActions;
  canSplit: boolean;
}) {
  const t = useTranslations('crew.ide');
  const [drop, setDrop] = useState<DropEdge | null>(null);
  const [menu, setMenu] = useState<{ anchor: ContextMenuAnchor; items: ContextMenuItem[] } | null>(null);
  const body = useRef<HTMLDivElement>(null);

  const dragOver = (e: DragEvent<HTMLElement>) => {
    if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    const r = body.current?.getBoundingClientRect();
    setDrop(r && canSplit ? edgeAt(r, e.clientX, e.clientY) : 'center');
  };
  const dropHere = (e: DragEvent<HTMLElement>, where: 'center' | 'body') => {
    const id = e.dataTransfer.getData(DRAG_TYPE);
    setDrop(null);
    if (!id) return;
    e.preventDefault();
    // El borde se calcula con el punto donde se soltó (el estado del último dragover puede no estar al día).
    const r = body.current?.getBoundingClientRect();
    actions.move(id, leaf.id, where === 'body' && r && canSplit ? edgeAt(r, e.clientX, e.clientY) : 'center');
  };

  const openMenu = (tabItem: IdeTab, from: HTMLElement, x?: number, y?: number) => {
    const r = from.getBoundingClientRect();
    const items: ContextMenuItem[] = [
      ...(canSplit
        ? [
            { key: 'right', label: t('splitRight'), onSelect: () => actions.move(tabItem.id, leaf.id, 'right') },
            { key: 'down', label: t('splitDown'), onSelect: () => actions.move(tabItem.id, leaf.id, 'bottom') },
          ]
        : []),
      { key: 'close', label: t('closeTab'), onSelect: () => actions.close(tabItem.id), divider: canSplit },
    ];
    setMenu({ anchor: { x: x ?? r.left + 12, y: y ?? r.bottom, label: labelOf(tabItem), returnFocus: from }, items });
  };

  const addMenu = (from: HTMLElement) => {
    const r = from.getBoundingClientRect();
    const kinds: TabKind[] = ['agent', 'chat', 'terminal', 'files', 'changes', 'pr', 'preview'];
    setMenu({
      anchor: { x: r.left, y: r.bottom, label: t('newTab'), returnFocus: from },
      items: kinds.map((k) => ({ key: k, label: t(`tab.${k}`), onSelect: () => actions.add(k, leaf.id) })),
    });
  };

  return (
    <section
      className="cw-leaf"
      data-focused={focused ? 'true' : 'false'}
      data-leaf={leaf.id}
      data-testid="crew-pane"
      hidden={hidden}
      onPointerDownCapture={() => actions.focusLeaf(leaf.id)}
      onFocusCapture={() => actions.focusLeaf(leaf.id)}
    >
      <div className="cw-tabbar" onDragOver={dragOver} onDragLeave={() => setDrop(null)} onDrop={(e) => dropHere(e, 'center')}>
        <div className="cw-tablist" role="tablist" aria-label={t('tabs')}>
          {leaf.tabs.map((x) => {
            const a = activity[x.id] ?? 'idle';
            return (
              <div key={x.id} className="cw-tab" data-active={x.id === leaf.active ? 'true' : 'false'} data-kind={x.kind} data-testid="crew-tab" data-tab={x.id}>
                <button
                  type="button"
                  role="tab"
                  className="cw-tab-main"
                  aria-selected={x.id === leaf.active}
                  aria-controls={`cw-tp-${x.id}`}
                  id={`cw-tb-${x.id}`}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData(DRAG_TYPE, x.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onClick={() => actions.activate(x.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    openMenu(x, e.currentTarget, e.clientX, e.clientY);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                      e.preventDefault();
                      openMenu(x, e.currentTarget);
                    }
                  }}
                >
                  {(x.kind === 'agent' || x.kind === 'terminal') && <i className="cw-dot" data-activity={a} aria-hidden="true" />}
                  <span className="cw-tab-label">{labelOf(x)}</span>
                </button>
                <button type="button" className="cw-tab-x" aria-label={t('closeNamed', { name: labelOf(x) })} onClick={() => actions.close(x.id)} data-testid="crew-tab-close">
                  <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                    <path d="M4 4l8 8M12 4l-8 8" stroke="currentColor" strokeWidth="1.5" fill="none" />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
        <button type="button" className="cw-icon-btn" aria-label={t('newTab')} aria-haspopup="menu" onClick={(e) => addMenu(e.currentTarget)} data-testid="crew-add-tab">
          <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
            <path d="M8 3v10M3 8h10" stroke="currentColor" strokeWidth="1.5" fill="none" />
          </svg>
        </button>
      </div>
      <div ref={body} className="cw-leaf-body" onDragOver={dragOver} onDragLeave={(e) => !e.currentTarget.contains(e.relatedTarget as Node) && setDrop(null)} onDrop={(e) => dropHere(e, 'body')}>
        {leaf.tabs.map((x) => (
          <div key={x.id} className="cw-tabpanel" role="tabpanel" id={`cw-tp-${x.id}`} aria-labelledby={`cw-tb-${x.id}`} hidden={x.id !== leaf.active}>
            {render(x, !hidden && x.id === leaf.active)}
          </div>
        ))}
        {drop && <div className="cw-drop" data-edge={drop} aria-hidden="true" />}
      </div>
      {menu && <ContextMenu anchor={menu.anchor} items={menu.items} onClose={() => setMenu(null)} />}
    </section>
  );
}
