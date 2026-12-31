'use client';

import LocalText from '@/components/ui/LocalText';
import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { DragEvent } from 'react';
import IssueLink from './IssueLink';
import { formatDate } from '@/lib/utils';
import type { ProjectMember, TrackIssueWithStatus } from '@/lib/track-data';
import type { TrackStatusRow } from '@/lib/db';
import type { IssuePatch } from '@/lib/track-tasks';
import { groupDropTarget, groupIssues, groupPreset, orderGroups, type BoardGroupBy } from '@/lib/track-views';
import { GroupReorderControls, useGroupReorder } from './GroupReorder';
import type { IssueDraft } from './useIssueStore';
import type { IssueSelection } from './BulkEdit';
import StatusBadge from './StatusBadge';
import TrackIcon from './TrackIcon';
import EstimateTotal from './EstimateTotal';
import { estimateSum } from '@/lib/track-issue-list';
import { openCommandMenu } from '@/lib/cmdk-context';
import { AssigneeMenu, DueDateMenu, PriorityIcon, PriorityMenu, QuickAdd, StatusDot, StatusToggle } from './InlineEditors';
import { isPendingIssue } from './useIssueStore';
import { safeHexColor } from '@/lib/track-color';
import { DEFAULT_DISPLAY_PROPS, type DisplayProp } from './IssueDisplayOptions';
import IssueRowProps from './IssueRowProps';
import type { TrackUiLabels } from './ui-labels';
import { InlineTitleEdit, useRenameTarget } from './InlineTitleEdit';

interface IssuesBoardProps {
  issues: TrackIssueWithStatus[];
  statuses: TrackStatusRow[];
  locale: string;
  /** Mover una card a otra columna (o cambiar su status desde el select). */
  onMove?: (issueId: string, patch: IssuePatch) => void;
  /** Campo que define las columnas (por defecto status). */
  groupBy?: BoardGroupBy;
  /** Nombres de proyecto por id (agrupar por proyecto). */
  projectNames?: Record<string, string>;
  /** Total por status en el servidor (con los filtros): si una columna tiene más que lo cargado, lo dice. */
  statusTotals?: Record<string, number>;
  /** Total real de cada columna (clave de la columna), para cualquier agrupado. */
  counts?: Record<string, number>;
  /** Display › Group totals › Estimate: las columnas suman estimaciones (`counts` del server si falta cargar). */
  estimates?: { counts?: Record<string, number> };
  /** Trae la página siguiente (columnas incompletas). */
  onLoadMore?: () => void;
  /** Mover varios issues a la vez (la selección arrastrada a una columna). */
  onMoveMany?: (issueIds: string[], patch: IssuePatch) => void;
  /** Selección múltiple (X, Shift o ⌘ clic en una card): se arrastra junta. */
  selection?: IssueSelection & { label: string };
  /** Varios teams con status juntados por nombre: las columnas de status no son de un team. */
  statusByName?: boolean;
  /** Milestones del project en orden (columnas por milestone). */
  milestones?: Array<{ id: string; name: string }>;
  /** Releases de los teams de la vista: los no publicados son columnas aunque estén vacíos (para soltarles issues). */
  releases?: Array<{ id: string; name: string; version?: string | null; status?: string; team?: string }>;
  labels: {
    noAssignee: string;
    empty: string;
    /** "Cargar más" al pie de una columna incompleta. */
    loadMore?: string;
    /** Columnas "sin valor" al agrupar por cycle / label / milestone / project. */
    noCycle?: string;
    noLabel?: string;
    noMilestone?: string;
    noProject?: string;
    noRelease?: string;
    noParent?: string;
  };
  /** Edición inline en las cards (checkbox, prioridad, asignado, fecha). */
  editing?: {
    members: ProjectMember[];
    onUpdate: (issueId: string, patch: IssuePatch) => void;
    onToggleDone: (issue: TrackIssueWithStatus) => void;
    ui: TrackUiLabels;
    today: string;
  };
  /** "+ New task" al pie de cada columna, con el valor de la columna preseteado. */
  onQuickCreate?: (title: string, preset: Partial<IssueDraft>) => void;
  /** Propiedades visibles de Display: las cards muestran solo esas (y ocultan las vacías). */
  show?: readonly DisplayProp[];
  /** Orden propio de las columnas (claves), guardado en la vista. */
  groupOrder?: string[];
  /** Arrastrar el asa de una columna o "Mover a la izquierda/derecha": el orden nuevo. */
  onReorderGroups?: (keys: string[]) => void;
  onResetGroupOrder?: () => void;
  /**
   * Tablero con filas (swimlanes, como Linear): este tablero es una fila. Las columnas salen de `all` (todos
   * los issues del tablero), así todas las filas tienen las mismas y quedan alineadas; `issues` son los de la fila.
   */
  lane?: BoardLane;
}

export interface BoardLane {
  /** Todos los issues del tablero: definen las columnas. */
  all: TrackIssueWithStatus[];
  /** 'headers': solo los encabezados de las columnas (con el total del tablero). 'cells': la fila, sin encabezados. */
  part: 'headers' | 'cells';
  /** Destino de arrastre de la fila (data-track-lane): soltar acá también cambia el valor de la fila. */
  drop?: string;
  /** Valor de la fila para lo que se crea en una de sus celdas. */
  preset?: Partial<IssueDraft> | null;
}

function cardLabels(raw: string): Array<{ id: string; name: string; color: string }> {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((l) => l && typeof l.id === 'string') : [];
  } catch {
    return [];
  }
}

const DRAG_TYPE = 'application/x-track-issue';

export default function IssuesBoard({
  issues,
  statuses,
  locale,
  onMove,
  groupBy = 'status',
  projectNames,
  labels,
  editing,
  onQuickCreate,
  show: showProps = DEFAULT_DISPLAY_PROPS,
  statusTotals,
  counts: countsProp,
  estimates,
  onLoadMore,
  onMoveMany,
  selection,
  statusByName = false,
  milestones,
  releases,
  groupOrder,
  onReorderGroups,
  onResetGroupOrder,
  lane,
}: IssuesBoardProps) {
  const t = useTranslations('track');
  const show = new Set<DisplayProp>(showProps);
  const [dragId, setDragId] = useState<string | null>(null);
  const renameIds = useMemo(() => issues.map((i) => i.id), [issues]);
  const [renaming, stopRename] = useRenameTarget(renameIds);
  const [overStatusId, setOverStatusId] = useState<string | null>(null);
  const counts = countsProp ?? (groupBy === 'status' ? statusTotals : undefined);

  // Status, prioridad, milestones y releases sin publicar muestran todas sus columnas aunque estén
  // vacías; el resto, solo los valores que tienen issues (más "sin valor" al final).
  const natural = groupIssues(lane ? lane.all : issues, groupBy, {
    statuses,
    projectNames,
    milestones,
    releases,
    includeEmpty:
      groupBy === 'status' ||
      groupBy === 'priority' ||
      (groupBy === 'planMilestone' && Boolean(milestones?.length)) ||
      (groupBy === 'release' && Boolean(releases)),
  }).filter((g) => groupBy !== 'status' || g.key !== '' || g.issues.length > 0);
  // Orden propio de las columnas (arrastrar el asa o el menú de la columna), como Linear.
  const ordered = orderGroups(natural, groupOrder);
  // En una fila, cada columna muestra solo los issues de la fila; el encabezado, ninguno (cuenta los de todo el tablero).
  const inLane = lane?.part === 'cells' ? new Set(issues.map((i) => i.id)) : null;
  const columns = !lane
    ? ordered
    : ordered.map((c) => ({ ...c, total: c.issues.length, estimate: estimateSum(c.issues), issues: inLane ? c.issues.filter((i) => inLane.has(i.id)) : [] }));
  const headersOnly = lane?.part === 'headers';
  const cellsOnly = lane?.part === 'cells';
  const reorder = useGroupReorder(
    columns.map((c) => c.key),
    'x',
    onReorderGroups,
  );

  /** Patch que aplica soltar en una columna (o null si ese agrupado no se puede mover). */
  const dropPatch = (key: string): IssuePatch | null => groupPreset(groupBy, key, { movable: true });
  const presetFor = (key: string): Partial<IssueDraft> | null => {
    const preset = groupPreset(groupBy, key);
    return preset && lane?.preset ? { ...preset, ...lane.preset } : preset;
  };
  const sameColumn = (issue: TrackIssueWithStatus, key: string) =>
    groupBy === 'status'
      ? issue.status_id === key
      : groupBy === 'priority'
        ? issue.priority === key
        : groupBy === 'planMilestone'
          ? (issue.plan_milestone_id ?? '') === key
          : (issue.assignee_id ?? '') === key;

  // Las columnas con data-track-drop las maneja TrackIssueDnd (con la selección);
  // el arrastre propio queda para las que no lo tienen (status de varios teams).
  const dropFor = (key: string) => (onMove || onMoveMany ? groupDropTarget(groupBy, key, statusByName) : undefined);
  const canDrag = Boolean(onMove) && (groupBy === 'status' || groupBy === 'priority' || groupBy === 'assignee' || groupBy === 'planMilestone');
  const priorityName = (key: string) => editing?.ui.priorities.find((p) => p.value === key)?.label ?? key;
  const columnName = (key: string, name: string) => {
    if (groupBy === 'priority') return priorityName(key);
    // Un padre de un team privado que no ves llega sin identificador: la columna dice "Issue padre".
    if (key && groupBy === 'parent') return name || t('display.groups.parent');
    if (key) return name || projectNames?.[key] || key;
    if (groupBy === 'assignee') return labels.noAssignee;
    if (groupBy === 'cycle') return labels.noCycle ?? '';
    if (groupBy === 'label') return labels.noLabel ?? '';
    if (groupBy === 'planMilestone') return labels.noMilestone ?? '';
    if (groupBy === 'plan') return labels.noProject ?? '';
    if (groupBy === 'release') return labels.noRelease ?? '';
    if (groupBy === 'parent') return labels.noParent ?? '';
    return name;
  };
  const selected = (id: string) => Boolean(selection?.selected.has(id));

  const onColumnDragOver = (e: DragEvent<HTMLDivElement>, statusId: string) => {
    if (!dragId && !e.dataTransfer.types.includes(DRAG_TYPE)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    if (overStatusId !== statusId) setOverStatusId(statusId);
  };

  const onColumnDragLeave = (e: DragEvent<HTMLDivElement>, statusId: string) => {
    const next = e.relatedTarget as Node | null;
    if (next && e.currentTarget.contains(next)) return;
    if (overStatusId === statusId) setOverStatusId(null);
  };

  const onColumnDrop = (e: DragEvent<HTMLDivElement>, statusId: string) => {
    e.preventDefault();
    const id = dragId ?? e.dataTransfer.getData(DRAG_TYPE);
    setDragId(null);
    setOverStatusId(null);
    if (!id || !onMove) return;
    const patch = dropPatch(statusId);
    if (!patch) return;
    // La card arrastrada estaba seleccionada: se mueve toda la selección.
    const ids = (selected(id) ? [...(selection?.selected ?? [])] : [id]).filter((x) => {
      const issue = issues.find((i) => i.id === x);
      return issue && !sameColumn(issue, statusId);
    });
    if (ids.length === 0) return;
    if (onMoveMany) onMoveMany(ids, patch);
    else ids.forEach((x) => onMove(x, patch));
  };

  return (
    <div
      className={`track-board${dragId ? ' is-dragging' : ''}${reorder.dragging ? ' is-reordering' : ''}${headersOnly ? ' is-lane-headers' : ''}${cellsOnly ? ' is-lane-cells' : ''}`}
      data-group-list={cellsOnly ? undefined : ''}
    >
      {columns.map((column, index) => {
        const colIssues = column.issues;
        const colKey = column.key;
        const title = columnName(colKey, column.name);
        const isOver = overStatusId === colKey;
        const isSource = dragId !== null && colIssues.some((i) => i.id === dragId);
        const preset = presetFor(colKey);
        const drop = dropFor(colKey);
        const ownDrop = canDrag && !drop;
        const loaded = lane ? ((column as { total?: number }).total ?? 0) : colIssues.length;
        const total = counts && !cellsOnly ? Math.max(counts[colKey] ?? 0, loaded) : loaded;
        const loadedEstimate = lane ? ((column as { estimate?: number }).estimate ?? 0) : estimateSum(colIssues);
        const estimate = estimates?.counts && !cellsOnly ? Math.max(estimates.counts[colKey] ?? 0, loadedEstimate) : loadedEstimate;
        return (
          <div
            key={colKey || 'none'}
            className={`track-board-column${isOver && !isSource ? ' is-drop-target' : ''}${reorder.itemClass(colKey)}`}
            data-track-drop={headersOnly ? undefined : drop}
            data-track-lane={cellsOnly ? lane?.drop : undefined}
            data-testid={headersOnly ? 'track-board-head' : 'track-board-column'}
            data-group-key={colKey}
            onDragOver={ownDrop ? (e) => onColumnDragOver(e, colKey) : undefined}
            onDragLeave={ownDrop ? (e) => onColumnDragLeave(e, colKey) : undefined}
            onDrop={ownDrop ? (e) => onColumnDrop(e, colKey) : undefined}
            aria-label={title}
          >
            {!cellsOnly && (
            <div className="track-board-header">
              <GroupReorderControls part="grip" groupKey={colKey} name={title} index={index} count={columns.length} axis="x" reorder={reorder} />
              {groupBy === 'status' && !editing ? (
                <StatusBadge name={title} color={column.color ?? null} category={column.category ?? null} />
              ) : (
                <span className="track-board-title">
                  {groupBy === 'status' && (
                    <StatusDot color={column.color ?? null} category={column.category ?? null} />
                  )}
                  {groupBy === 'priority' && <PriorityIcon priority={colKey as TrackIssueWithStatus['priority']} />}
                  {groupBy === 'label' && column.color && (
                    <span className="track-label-tag-dot" style={{ background: column.color }} aria-hidden />
                  )}
                  {groupBy === 'planMilestone' && <span className="tp-ms-diamond" aria-hidden />}
                  {groupBy === 'plan' && <TrackIcon name="plans" size={13} />}
                  {groupBy === 'release' && <TrackIcon name="release" size={13} />}
                  {groupBy === 'parent' && <TrackIcon name="parent" size={13} />}
                  {title}
                </span>
              )}
              <span className="track-board-count" data-testid="track-board-count">
                {estimates ? <EstimateTotal value={estimate} /> : total}
              </span>
              <GroupReorderControls
                part="menu"
                groupKey={colKey}
                name={title}
                index={index}
                count={columns.length}
                axis="x"
                reorder={reorder}
                onReset={groupOrder?.length ? onResetGroupOrder : undefined}
              />
            </div>
            )}
            {!headersOnly && (
            <div className="track-board-cards">
              {colIssues.length === 0 && !cellsOnly && !(onQuickCreate && preset) && <p className="track-board-empty">{labels.empty}</p>}
              {colIssues.map((issue) => {
                const pending = isPendingIssue(issue);
                const draggable = (canDrag || Boolean(drop)) && !pending;
                const completed = issue.status_category === 'done' || issue.status_category === 'cancelled';
                const isSelected = selected(issue.id);
                return (
                  <div
                    key={issue.id}
                    className={[
                      'track-board-card',
                      dragId === issue.id || (dragId && isSelected && selected(dragId)) ? 'is-dragging' : '',
                      pending ? 'is-pending' : '',
                      editing && completed ? 'is-completed' : '',
                      draggable ? 'is-draggable' : '',
                      isSelected ? 'is-selected' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    draggable={draggable && renaming !== issue.id}
                    data-issue-key={pending ? undefined : issue.id}
                    data-issue-id={pending || !selection ? undefined : issue.id}
                    data-issue-identifier={issue.identifier}
                    data-issue-team={issue.project_id}
                    data-sort-order={issue.sub_order ?? undefined}
                    data-issue-row={pending ? undefined : ''}
                    data-href={pending ? undefined : `/app/track/issues/${issue.id}`}
                    title={draggable && editing ? editing.ui.inline.dragHint : undefined}
                    // Shift + clic suma un rango a la selección (⌘ clic lo maneja TrackIssueDnd con la casilla).
                    onClickCapture={
                      selection && !pending
                        ? (e) => {
                            if (!e.shiftKey || e.metaKey || e.ctrlKey) return;
                            if ((e.target as Element).closest('input, textarea, select, [role="menu"]')) return;
                            e.preventDefault();
                            e.stopPropagation();
                            selection.toggle(issue.id, true);
                          }
                        : undefined
                    }
                    onDragStart={
                      draggable
                        ? (e) => {
                            e.dataTransfer.setData(DRAG_TYPE, issue.id);
                            e.dataTransfer.setData('text/plain', issue.identifier);
                            e.dataTransfer.effectAllowed = 'move';
                            setDragId(issue.id);
                          }
                        : undefined
                    }
                    onDragEnd={() => {
                      setDragId(null);
                      setOverStatusId(null);
                    }}
                  >
                    {selection && !pending && (
                      // Casilla para lectores de pantalla y para ⌘ clic (TrackIssueDnd la clickea).
                      <input
                        type="checkbox"
                        className="track-sr-only"
                        tabIndex={-1}
                        aria-label={`${selection.label} ${issue.identifier}`}
                        checked={isSelected}
                        onClick={(e) => {
                          e.stopPropagation();
                          selection.toggle(issue.id, e.shiftKey);
                        }}
                        onChange={() => undefined}
                        data-testid="track-select-card"
                      />
                    )}
                    {editing ? (
                      <>
                        <div className="track-board-card-head">
                          <span className="track-board-card-id">
                            {show.has('status') && (
                              <StatusToggle
                                color={issue.status_color}
                                category={issue.status_category}
                                disabled={pending}
                                onToggle={() => editing.onToggleDone(issue)}
                                labels={editing.ui.inline}
                              />
                            )}
                            {show.has('id') && <span className="track-identifier">{issue.identifier}</span>}
                          </span>
                          {show.has('priority') && issue.priority !== 'none' && (
                            <span className="track-board-card-tools">
                              <PriorityMenu
                                compact
                                priority={issue.priority}
                                priorities={editing.ui.priorities}
                                disabled={pending}
                                label={editing.ui.inline.priority}
                                onChange={(priority) => editing.onUpdate(issue.id, { priority })}
                              />
                            </span>
                          )}
                        </div>
                        {/* Por padre, la columna ya dice cuál es: la tarjeta no lo repite. */}
                        {issue.parent_identifier && groupBy !== 'parent' && (
                          <p className="track-board-card-parent" title={issue.parent_title ?? undefined}>
                            <TrackIcon name="parent" size={11} />
                            <span className="track-identifier">{issue.parent_identifier}</span>
                            <span className="track-board-card-parent-title">{issue.parent_title}</span>
                          </p>
                        )}
                        {editing && renaming === issue.id && !pending ? (
                          <InlineTitleEdit
                            value={issue.title}
                            label={editing.ui.inline.rename}
                            className="track-board-card-title"
                            onSave={(title) => editing.onUpdate(issue.id, { title })}
                            onDone={stopRename}
                          />
                        ) : pending ? (
                          <p className="track-board-card-title">{issue.title || t('issues.untitled')}</p>
                        ) : (
                          <IssueLink href={`/app/track/issues/${issue.id}`} className="track-board-card-title" draggable={false}>
                            {issue.title || t('issues.untitled')}
                          </IssueLink>
                        )}
                        {show.has('labels') && cardLabels(issue.labels).length > 0 && (
                          <div className="track-board-card-labels">
                            {cardLabels(issue.labels).map((l) => (
                              <span key={l.id} className="track-label-tag">
                                <span className="track-label-tag-dot" style={{ background: safeHexColor(l.color, '#767676') }} aria-hidden />
                                {l.name}
                              </span>
                            ))}
                          </div>
                        )}
                        <div className="track-board-card-meta">
                          {show.has('assignee') && (
                            <AssigneeMenu
                              compact
                              assigneeId={issue.assignee_id}
                              assigneeName={issue.assignee_name}
                              assigneeEmail={issue.assignee_email}
                              members={editing.members}
                              disabled={pending}
                              label={editing.ui.inline.assignee}
                              noAssignee={labels.noAssignee}
                              onChange={(assigneeId) => editing.onUpdate(issue.id, { assigneeId })}
                            />
                          )}
                          {show.has('due') && issue.due_date && (
                            <DueDateMenu
                              dueDate={issue.due_date}
                              locale={locale}
                              today={editing.today}
                              disabled={pending}
                              labels={editing.ui.inline}
                              onChange={(dueDate) => editing.onUpdate(issue.id, { dueDate })}
                            />
                          )}
                          {issue.child_count > 0 && (
                            <span className="track-subtask-indicator">
                              <TrackIcon name="subtasks" size={12} />
                              {issue.child_done ?? 0}/{issue.child_count}
                            </span>
                          )}
                          {show.has('cycle') && issue.cycle_name && <span className="track-board-cycle">{issue.cycle_name}</span>}
                          {show.has('project') && issue.plan_name && (
                            <span className="track-board-cycle">
                              <TrackIcon name="plans" size={11} /> {issue.plan_name}
                            </span>
                          )}
                          <IssueRowProps issue={issue} show={(p) => show.has(p)} locale={locale} className="track-row-props is-card" />
                        </div>
                      </>
                    ) : (
                      <>
                        <IssueLink href={`/app/track/issues/${issue.id}`} className="track-board-card-link" draggable={false}>
                          <div className="track-board-card-head">
                            <span className="track-identifier">{issue.identifier}</span>
                            <PriorityIcon priority={issue.priority} />
                          </div>
                          <p className="track-board-card-title">{issue.title || t('issues.untitled')}</p>
                          <div className="track-board-card-meta">
                            <span>{issue.assignee_name ?? labels.noAssignee}</span>
                            {issue.child_count > 0 && (
                              <span className="track-subtask-indicator">
                                <TrackIcon name="subtasks" size={12} />
                                {issue.child_count}
                              </span>
                            )}
                            {issue.cycle_name && <span className="track-board-cycle">{issue.cycle_name}</span>}
                            {issue.due_date && (
                              <span className="track-board-due"><LocalText>{formatDate(issue.due_date, locale)}</LocalText></span>
                            )}
                          </div>
                        </IssueLink>
                        {onMove && (
                          <div className="track-board-card-actions">
                            {/* Mover sin arrastrar: el mismo menú de estado que S (filtro, flechas, 1–9). */}
                            <button
                              type="button"
                              className="track-board-status-btn"
                              aria-label={`${t('issues.changeStatus')}: ${issue.status_name ?? ''}`}
                              title={`${t('issues.changeStatus')} · S`}
                              onClick={(e) => openCommandMenu('status', { anchor: e.currentTarget, targetId: issue.id })}
                            >
                              <StatusDot color={issue.status_color} category={issue.status_category} />
                              <span>{issue.status_name}</span>
                            </button>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
              {onQuickCreate && editing && preset && (
                <QuickAdd
                  variant="card"
                  labels={editing.ui.quick}
                  onCreate={(title) => onQuickCreate(title, preset)}
                />
              )}
              {counts && !lane && onLoadMore && labels.loadMore && (counts[colKey] ?? 0) > colIssues.length && (
                <button type="button" className="btn btn-sm btn-ghost track-board-more" onClick={onLoadMore} data-testid="track-board-more">
                  {labels.loadMore}
                </button>
              )}
            </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
