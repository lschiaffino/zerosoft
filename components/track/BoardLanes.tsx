'use client';

import { useState, type ComponentProps } from 'react';
import type { TrackIssueWithStatus } from '@/lib/track-data';
import { groupDropTarget, groupIssues, groupPreset, type IssueGroupBy } from '@/lib/track-views';
import IssuesBoard from './IssuesBoard';
import { PriorityIcon, StatusDot } from './InlineEditors';
import TrackIcon from './TrackIcon';
import EstimateTotal from './EstimateTotal';
import { estimateSum } from '@/lib/track-issue-list';

type BoardProps = ComponentProps<typeof IssuesBoard>;

interface BoardLanesProps extends Omit<BoardProps, 'lane'> {
  /** Campo de las filas (distinto del de las columnas). */
  rowsBy: IssueGroupBy;
  /** Nombre de una fila (prioridades traducidas, "Sin asignar", el nombre del team). */
  laneName: (key: string, name: string) => string;
  toggleLabel: (name: string) => string;
  /** Total real de cada fila en el servidor (clave de la fila), cuando faltan páginas por cargar. */
  laneCounts?: Record<string, number>;
  /** Display › Group totals › Estimate: la suma de estimaciones de cada fila en el server (si falta cargar). */
  laneEstimates?: Record<string, number>;
}

/**
 * Tablero con filas (swimlanes, como el sub-agrupado del board de Linear): las columnas de siempre y, cruzadas,
 * una fila por asignado, prioridad, cycle, project, team o estado. Los encabezados de columna van una vez,
 * arriba; cada fila se pliega. Arrastrar una tarjeta a la celda de otra fila cambia las dos cosas (TrackIssueDnd
 * lee data-track-lane). Las filas salen de los issues ya cargados; con páginas por cargar, la cuenta de cada fila es el total real
 * (laneCounts); el pie de la lista ("Showing N of M · Load more") trae la página siguiente.
 */
export default function BoardLanes({ rowsBy, laneName, toggleLabel, laneCounts, laneEstimates, ...board }: BoardLanesProps) {
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set());
  const lanes = groupIssues(board.issues, rowsBy, { statuses: board.statuses, projectNames: board.projectNames }).filter((l) => l.issues.length > 0);
  const toggle = (key: string) =>
    setClosed((cur) => {
      const next = new Set(cur);
      if (!next.delete(key)) next.add(key);
      return next;
    });
  return (
    <div className="track-board-lanes" data-testid="track-board-lanes">
      <div className="track-board-lanes-in">
        <IssuesBoard {...board} lane={{ all: board.issues, part: 'headers' }} />
        {lanes.map((l) => {
          const name = laneName(l.key, l.name);
          const open = !closed.has(l.key);
          return (
            <section key={l.key || 'none'} className="track-board-lane" data-testid="track-board-lane" data-lane-key={l.key} aria-label={name}>
              <h3 className="track-board-lane-head">
                <button type="button" className="track-board-lane-toggle" aria-expanded={open} aria-label={toggleLabel(name)} onClick={() => toggle(l.key)}>
                  <span className={`track-board-lane-chevron${open ? '' : ' is-closed'}`} aria-hidden>
                    <TrackIcon name="chevronDown" size={10} />
                  </span>
                  {rowsBy === 'priority' && <PriorityIcon priority={l.key as TrackIssueWithStatus['priority']} />}
                  {rowsBy === 'status' && <StatusDot color={l.color ?? null} category={l.category ?? null} />}
                  <span className="track-board-lane-name">{name}</span>
                  <span className="track-board-lane-count" data-testid="track-board-lane-count">
                    {board.estimates ? (
                      <EstimateTotal value={Math.max(laneEstimates?.[l.key] ?? 0, estimateSum(l.issues))} />
                    ) : (
                      Math.max(laneCounts?.[l.key] ?? 0, l.issues.length)
                    )}
                  </span>
                </button>
              </h3>
              {open && (
                <IssuesBoard
                  {...board}
                  issues={l.issues}
                  onReorderGroups={undefined}
                  onResetGroupOrder={undefined}
                  lane={{
                    all: board.issues,
                    part: 'cells',
                    drop: board.onMove || board.onMoveMany ? groupDropTarget(rowsBy, l.key, board.statusByName) : undefined,
                    preset: groupPreset(rowsBy, l.key),
                  }}
                />
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}
