'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import type { TrackStatusRow } from '@/lib/db';
import type { ProjectMember } from '@/lib/track-data';

import { addDays, formatDay, isCompletedCategory, toIsoDay, type IssuePriority } from '@/lib/track-tasks';
import type { TrackUiLabels } from './ui-labels';

// ---------- Visuales chicos ----------

export { priorityColor, PriorityIcon, StatusDot } from './glyphs';
import { PriorityIcon, StatusDot } from './glyphs';

function initials(name: string | null | undefined, email?: string | null): string {
  const src = (name || email || '?').trim();
  return src[0]?.toUpperCase() ?? '?';
}

// ---------- Glifo de status que completa ----------

/**
 * El glifo de status es el control de terminado (como en Linear): un clic
 * pasa el issue al primer "Hecho" y otro lo reabre.
 */
export function StatusToggle({
  color,
  category,
  disabled,
  onToggle,
  labels,
}: {
  color: string | null;
  category: string | null;
  disabled?: boolean;
  onToggle: () => void;
  labels: TrackUiLabels['inline'];
}) {
  const checked = isCompletedCategory(category);
  const label = checked ? labels.markOpen : labels.markDone;
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      title={label}
      className="track-status-toggle"
      disabled={disabled}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        onToggle();
      }}
    >
      <StatusDot color={color} category={category} />
    </button>
  );
}

// ---------- Popover base ----------

interface PopoverProps {
  trigger: ReactNode;
  ariaLabel: string;
  disabled?: boolean;
  className?: string;
  children: (close: () => void) => ReactNode;
  width?: number;
  /** Menú de acciones: crece hasta el espacio libre de la pantalla en vez de cortarse a 300px con scroll. */
  fit?: boolean;
  testId?: string;
}

/**
 * Menú flotante anclado al trigger con `position: fixed` (para no quedar
 * recortado por contenedores con overflow). Cierra con Esc, click afuera,
 * scroll o resize, y devuelve el foco al trigger.
 */
export function Popover({ trigger, ariaLabel, disabled, className, children, width = 220, fit = false, testId }: PopoverProps) {
  const [open, setOpen] = useState(false);
  // Fuera del flujo desde el primer render: si no, el menú empuja al trigger
  // (en una fila flex) antes de medirlo y queda corrido.
  const HIDDEN: CSSProperties = { position: 'fixed', top: 0, left: 0, visibility: 'hidden' };
  const [style, setStyle] = useState<CSSProperties>(HIDDEN);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const close = useCallback((refocus = true) => {
    setOpen(false);
    setStyle({ position: 'fixed', top: 0, left: 0, visibility: 'hidden' });
    if (refocus) triggerRef.current?.focus();
  }, []);

  useLayoutEffect(() => {
    if (!open || !triggerRef.current) return;
    const r = triggerRef.current.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom;
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    const up = spaceBelow < 300 && r.top > spaceBelow;
    // Con `fit`, todo el espacio hasta el borde (menos un margen): las últimas acciones (Archivar, Borrar) no quedan
    // escondidas detrás de un scroll que no se nota.
    const maxHeight = fit ? Math.max(160, (up ? r.top : spaceBelow) - 16) : undefined;
    setStyle(
      up
        ? { position: 'fixed', left, bottom: window.innerHeight - r.top + 4, width, maxHeight }
        : { position: 'fixed', left, top: r.bottom + 4, width, maxHeight },
    );
  }, [open, width, fit]);

  useEffect(() => {
    if (!open) return;
    const first = menuRef.current?.querySelector<HTMLElement>('[data-autofocus], [role="menuitemradio"][aria-checked="true"], [role="menuitemradio"], input');
    first?.focus();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (menuRef.current?.contains(t) || triggerRef.current?.contains(t)) return;
      close(false);
    };
    const onScroll = (e: Event) => {
      if (menuRef.current?.contains(e.target as Node)) return;
      close(false);
    };
    const onResize = () => close(false);
    // Esc cierra aunque el foco no haya entrado al menú (un menú sin ítems enfocables, un clic afuera de la fila).
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onEsc, true);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('keydown', onEsc, true);
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, close]);

  const onMenuKeyDown = (e: ReactKeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
      return;
    }
    if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp' && e.key !== 'Home' && e.key !== 'End') return;
    const items = Array.from(menuRef.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]') ?? []);
    if (items.length === 0) return;
    e.preventDefault();
    const idx = items.indexOf(document.activeElement as HTMLElement);
    let next = 0;
    if (e.key === 'ArrowDown') next = idx < 0 ? 0 : (idx + 1) % items.length;
    else if (e.key === 'ArrowUp') next = idx <= 0 ? items.length - 1 : idx - 1;
    else if (e.key === 'End') next = items.length - 1;
    items[next]?.focus();
  };

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`track-inline-trigger${className ? ` ${className}` : ''}`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={ariaLabel}
        title={ariaLabel}
        disabled={disabled}
        data-testid={testId}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setOpen((o) => !o);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
        }}
      >
        {trigger}
      </button>
      {open && (
        <div
          ref={menuRef}
          className="track-menu"
          role="menu"
          aria-label={ariaLabel}
          style={style}
          onKeyDown={onMenuKeyDown}
          onClick={(e) => e.stopPropagation()}
        >
          {children(() => close())}
        </div>
      )}
    </>
  );
}

interface MenuOption {
  value: string;
  label: string;
  icon?: ReactNode;
}

export function OptionList({
  options,
  value,
  onSelect,
}: {
  options: MenuOption[];
  value: string;
  onSelect: (value: string) => void;
}) {
  return (
    <>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          role="menuitemradio"
          aria-checked={o.value === value}
          className={`track-menu-item${o.value === value ? ' is-active' : ''}`}
          onClick={() => onSelect(o.value)}
        >
          {o.icon}
          <span className="track-menu-label">{o.label}</span>
          {o.value === value && (
            <span className="track-menu-check" aria-hidden>
              ✓
            </span>
          )}
        </button>
      ))}
    </>
  );
}

// ---------- Editores ----------

export function StatusMenu({
  statusId,
  statusName,
  statusColor,
  statusCategory,
  statuses,
  onChange,
  disabled,
  label,
  textOnly,
  glyphOnly,
}: {
  statusId: string | null;
  statusName: string | null;
  statusColor: string | null;
  statusCategory: string | null;
  statuses: TrackStatusRow[];
  onChange: (statusId: string) => void;
  disabled?: boolean;
  label: string;
  /** Solo el nombre: el glifo va aparte como control de terminado. */
  textOnly?: boolean;
  /** Solo el glifo (filas densas como los sub-issues). */
  glyphOnly?: boolean;
}) {
  return (
    <Popover
      ariaLabel={`${label}: ${statusName ?? '–'}`}
      disabled={disabled || statuses.length === 0}
      className={glyphOnly ? 'is-glyph' : undefined}
      trigger={
        <>
          {!textOnly && <StatusDot color={statusColor} category={statusCategory} />}
          {!glyphOnly && <span className="track-inline-text">{statusName ?? '–'}</span>}
        </>
      }
    >
      {(close) => (
        <OptionList
          value={statusId ?? ''}
          options={statuses.map((s) => ({
            value: s.id,
            label: s.name,
            icon: <StatusDot color={s.color} category={s.category} />,
          }))}
          onSelect={(v) => {
            close();
            if (v !== statusId) onChange(v);
          }}
        />
      )}
    </Popover>
  );
}

export function PriorityMenu({
  priority,
  priorities,
  onChange,
  disabled,
  label,
  compact,
}: {
  priority: IssuePriority;
  priorities: TrackUiLabels['priorities'];
  onChange: (priority: IssuePriority) => void;
  disabled?: boolean;
  label: string;
  compact?: boolean;
}) {
  const current = priorities.find((p) => p.value === priority)?.label ?? priority;
  return (
    <Popover
      ariaLabel={`${label}: ${current}`}
      disabled={disabled}
      width={180}
      trigger={
        <>
          <PriorityIcon priority={priority} />
          {!compact && <span className="track-inline-text">{current}</span>}
        </>
      }
    >
      {(close) => (
        <OptionList
          value={priority}
          options={priorities.map((p) => ({ value: p.value, label: p.label, icon: <PriorityIcon priority={p.value} /> }))}
          onSelect={(v) => {
            close();
            if (v !== priority) onChange(v as IssuePriority);
          }}
        />
      )}
    </Popover>
  );
}

export function AssigneeMenu({
  assigneeId,
  assigneeName,
  assigneeEmail,
  members,
  onChange,
  disabled,
  label,
  noAssignee,
  compact,
}: {
  assigneeId: string | null;
  assigneeName: string | null;
  assigneeEmail: string | null;
  members: ProjectMember[];
  onChange: (assigneeId: string | null) => void;
  disabled?: boolean;
  label: string;
  noAssignee: string;
  compact?: boolean;
}) {
  const display = assigneeId ? assigneeName || assigneeEmail || '–' : noAssignee;
  return (
    <Popover
      ariaLabel={`${label}: ${display}`}
      disabled={disabled}
      width={240}
      trigger={
        <>
          {assigneeId ? (
            <span className="track-avatar">{initials(assigneeName, assigneeEmail)}</span>
          ) : (
            <span className="track-avatar track-avatar-empty" aria-hidden />
          )}
          {!compact && <span className={`track-inline-text${assigneeId ? '' : ' is-dim'}`}>{display}</span>}
        </>
      }
    >
      {(close) => (
        <OptionList
          value={assigneeId ?? ''}
          options={[
            { value: '', label: noAssignee, icon: <span className="track-avatar track-avatar-empty" aria-hidden /> },
            ...members.map((m) => ({
              value: m.id,
              label: m.name || m.email,
              icon: <span className="track-avatar">{initials(m.name, m.email)}</span>,
            })),
          ]}
          onSelect={(v) => {
            close();
            const next = v || null;
            if (next !== assigneeId) onChange(next);
          }}
        />
      )}
    </Popover>
  );
}

export function DueDateMenu({
  dueDate,
  locale,
  onChange,
  disabled,
  labels,
  today,
  label,
  plain = false,
}: {
  dueDate: string | null;
  locale: string;
  onChange: (dueDate: string | null) => void;
  disabled?: boolean;
  labels: TrackUiLabels['inline'];
  today: string;
  /** Nombre del campo para lectores de pantalla (por defecto, la fecha límite). */
  label?: string;
  /** Sin marcar vencida ni de hoy (p. ej. la fecha de inicio). */
  plain?: boolean;
}) {
  const day = dueDate ? dueDate.slice(0, 10) : null;
  const overdue = !plain && day !== null && day < today;
  const isToday = day === today;
  const display = day ? (isToday ? labels.today : formatDay(day, locale, today)) : labels.noDate;
  const set = (v: string | null, close: () => void) => {
    close();
    if (v !== day) onChange(v);
  };
  return (
    <Popover
      ariaLabel={`${label ?? labels.dueDate}: ${display}`}
      disabled={disabled}
      width={220}
      className={overdue ? 'is-overdue' : isToday && !plain ? 'is-today' : undefined}
      trigger={
        <>
          <svg className="track-inline-cal" viewBox="0 0 16 16" aria-hidden>
            <rect x="2.5" y="3.5" width="11" height="10" rx="1.5" />
            <path d="M2.5 6.5h11M5.5 2v3M10.5 2v3" />
          </svg>
          <span className={`track-inline-text${day ? '' : ' is-dim'}`}>{display}</span>
        </>
      }
    >
      {(close) => (
        <>
          <button type="button" role="menuitem" className="track-menu-item" onClick={() => set(today, close)}>
            <span className="track-menu-label">{labels.today}</span>
            <span className="track-menu-meta">{formatDay(today, locale, today)}</span>
          </button>
          <button type="button" role="menuitem" className="track-menu-item" onClick={() => set(addDays(today, 1), close)}>
            <span className="track-menu-label">{labels.tomorrow}</span>
            <span className="track-menu-meta">{formatDay(addDays(today, 1), locale, today)}</span>
          </button>
          <button type="button" role="menuitem" className="track-menu-item" onClick={() => set(addDays(today, 7), close)}>
            <span className="track-menu-label">{labels.nextWeek}</span>
            <span className="track-menu-meta">{formatDay(addDays(today, 7), locale, today)}</span>
          </button>
          <div className="track-menu-sep" />
          <label className="track-menu-date">
            <span>{labels.pickDate}</span>
            <input
              type="date"
              defaultValue={day ?? ''}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  const v = (e.target as HTMLInputElement).value;
                  set(v || null, close);
                }
              }}
              onChange={(e) => {
                // Los pickers nativos disparan change al elegir: aplicar directo.
                const v = e.target.value;
                if (/^\d{4}-\d{2}-\d{2}$/.test(v)) set(v, close);
              }}
            />
          </label>
          {day && (
            <>
              <div className="track-menu-sep" />
              <button type="button" role="menuitem" className="track-menu-item" onClick={() => set(null, close)}>
                <span className="track-menu-label">{labels.clear}</span>
              </button>
            </>
          )}
        </>
      )}
    </Popover>
  );
}

// ---------- Quick-add inline ----------

/**
 * "+ New task": botón que se convierte en input. Enter crea (sin esperar a la
 * API) y deja el foco para la siguiente; Esc cancela.
 */
export function QuickAdd({
  labels,
  onCreate,
  projects,
  defaultProjectId,
  variant = 'row',
}: {
  labels: TrackUiLabels['quick'];
  onCreate: (title: string, projectId: string) => void;
  projects?: Array<{ id: string; name: string }>;
  defaultProjectId?: string;
  variant?: 'row' | 'card';
}) {
  const [open, setOpen] = useState(false);
  const [value, setValue] = useState('');
  const [projectId, setProjectId] = useState(defaultProjectId ?? projects?.[0]?.id ?? '');
  const inputRef = useRef<HTMLInputElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  const submit = () => {
    const title = value.trim();
    if (!title || (projects && projects.length > 0 && !projectId)) return;
    onCreate(title, projectId);
    setValue('');
    inputRef.current?.focus();
  };

  if (!open) {
    return (
      <button type="button" className={`track-quick-add-btn track-quick-add-${variant}`} onClick={() => setOpen(true)}>
        <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M12 5v14M5 12h14" />
        </svg>
        {labels.newTask}
      </button>
    );
  }

  return (
    <div
      ref={wrapRef}
      className={`track-quick-add track-quick-add-${variant}`}
      onBlur={(e) => {
        if (wrapRef.current?.contains(e.relatedTarget as Node)) return;
        if (!value.trim()) setOpen(false);
      }}
    >
      {projects && projects.length > 1 && (
        // Team del issue nuevo: menú con flechas (sin <select>), como el chip del composer.
        <Popover
          ariaLabel={`${labels.project}: ${projects.find((p) => p.id === projectId)?.name ?? ''}`}
          className="track-quick-add-project"
          width={220}
          trigger={<span className="track-inline-text">{projects.find((p) => p.id === projectId)?.name}</span>}
        >
          {(close) => (
            <OptionList
              value={projectId}
              options={projects.map((p) => ({ value: p.id, label: p.name }))}
              onSelect={(v) => {
                close();
                setProjectId(v);
                window.setTimeout(() => inputRef.current?.focus(), 0);
              }}
            />
          )}
        </Popover>
      )}
      <input
        ref={inputRef}
        type="text"
        value={value}
        aria-label={labels.newTask}
        placeholder={labels.placeholder}
        maxLength={500}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            setValue('');
            setOpen(false);
          }
        }}
      />
      <span className="track-quick-add-hint" aria-hidden>
        {labels.hint}
      </span>
    </div>
  );
}

/** Mensaje flotante para errores de guardado (con revert). */
export function TrackToast({ message, onDismiss, dismissLabel }: { message: string | null; onDismiss: () => void; dismissLabel: string }) {
  if (!message) return null;
  return (
    <div className="ui-toasts" role="status" aria-live="polite">
      <div className="ui-toast" data-tone="error">
        <span>{message}</span>
        <button type="button" className="ui-toast-action" onClick={onDismiss}>
          {dismissLabel}
        </button>
      </div>
    </div>
  );
}

/** Hoy en la zona horaria del navegador (se recalcula al montar). */
export function useToday(initial?: string): string {
  const [today, setToday] = useState(() => initial ?? toIsoDay(new Date()));
  useEffect(() => {
    setToday(toIsoDay(new Date()));
  }, []);
  return today;
}
