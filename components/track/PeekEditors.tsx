'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { TrackStatusRow } from '@/lib/db';
import type { ProjectMember, TrackIssueWithStatus } from '@/lib/track-data';
import { isCompletedCategory } from '@/lib/track-tasks';
import { TRACK_MARKDOWN_MAX } from '@/lib/track-markdown';
import { offlineFetch } from '@/lib/offline-fetch';
import RichEditor, { type UploadResult } from './RichEditor';
import { StatusDot } from './InlineEditors';
import { ProgressRing } from './ProgressRing';
import TrackIcon from './TrackIcon';
import { TRACK_ISSUES_CHANGED } from './trackEvents';
import { isPendingIssue, useIssueStore } from './useIssueStore';

/**
 * Lo que se edita en la vista rápida (Espacio) además de las propiedades:
 * título, descripción con el mismo editor del issue y sub-issues (marcar y
 * agregar). Mismo guardado que la página del issue: el título al salir o con
 * Enter (con ⌘Z), la descripción al dejar de tipear y al salir.
 */

function descriptionText(raw: string): string {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map((b: { text?: string }) => b.text ?? '').join('\n') : raw;
  } catch {
    return raw;
  }
}

/**
 * Título: se ve como texto y un clic (o Enter con el foco, o R) lo vuelve
 * editable. Enter o salir guarda, Esc vuelve al anterior.
 */
export function PeekTitle({
  issue,
  placeholder,
  label,
  editSignal = 0,
  onSave,
}: {
  issue: TrackIssueWithStatus;
  placeholder: string;
  label: string;
  /** Sube para entrar a editar desde afuera (atajo R). */
  editSignal?: number;
  onSave: (title: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(issue.title);
  const ref = useRef<HTMLTextAreaElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const issueTitle = useRef(issue.title);
  issueTitle.current = issue.title;
  // Un cambio de afuera (la fila, ⌘Z, otra persona) se ve si no se está escribiendo.
  // Lo recién guardado se ve hasta que la fila lo trae (o vuelve atrás si falló).
  const pending = useRef<string | null>(null);
  useEffect(() => {
    if (editing) return;
    if (pending.current !== null) {
      if (issue.title !== pending.current) return;
      pending.current = null;
    }
    setDraft(issue.title);
  }, [issue.title, editing]);
  const seenSignal = useRef(editSignal);
  useEffect(() => {
    if (editSignal === seenSignal.current) return;
    seenSignal.current = editSignal;
    setEditing(true);
  }, [editSignal]);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [draft, editing]);
  useEffect(() => {
    if (!editing) return;
    const el = ref.current;
    if (!el) return;
    el.focus();
    el.setSelectionRange(el.value.length, el.value.length);
  }, [editing]);
  const active = useRef(false);
  useEffect(() => {
    active.current = editing;
  }, [editing]);
  const finish = (save: boolean) => {
    // Enter y después el blur del textarea que se va: se guarda una sola vez.
    if (!active.current) return;
    active.current = false;
    const next = draft.replace(/\s+/g, ' ').trim();
    if (save && next && next !== issue.title) {
      pending.current = next;
      // Si no llega en unos segundos (falló y volvió atrás), se muestra el título real.
      window.setTimeout(() => {
        if (pending.current === next) {
          pending.current = null;
          setDraft(issueTitle.current);
        }
      }, 5000);
      onSave(next);
    }
    setDraft(save && next ? next : issue.title);
    setEditing(false);
    window.setTimeout(() => button.current?.focus(), 0);
  };
  return (
    <h2 className="track-peek-title">
      {editing ? (
        <textarea
          ref={ref}
          className="track-peek-title-input"
          value={draft}
          rows={1}
          maxLength={500}
          placeholder={placeholder}
          aria-label={label}
          onChange={(e) => setDraft(e.target.value.replace(/\n/g, ' '))}
          onBlur={() => finish(true)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              finish(true);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              e.stopPropagation();
              finish(false);
            }
          }}
          data-testid="track-peek-title-input"
        />
      ) : (
        <button
          ref={button}
          type="button"
          className="track-peek-title-btn"
          title={`${label} · R`}
          aria-keyshortcuts="R"
          onClick={() => setEditing(true)}
          data-testid="track-peek-title"
        >
          {draft || placeholder}
        </button>
      )}
    </h2>
  );
}

/** Descripción con el editor del issue: se guarda al dejar de tipear un momento y al salir. */
export function PeekDescription({
  issue,
  label,
  placeholder,
  members,
  saveError,
  tooLarge,
  onSaved,
}: {
  issue: TrackIssueWithStatus;
  label: string;
  placeholder: string;
  members: ProjectMember[];
  saveError: string;
  tooLarge: string;
  onSaved: () => void;
}) {
  const initial = descriptionText(issue.description);
  const [draft, setDraft] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(initial);
  const saved = useRef(initial.trim());
  const editing = useRef(false);
  const timer = useRef<number | null>(null);
  const issueRef = useRef(issue);
  issueRef.current = issue;
  const onSavedRef = useRef(onSaved);
  onSavedRef.current = onSaved;

  // Cambio de afuera (otra persona, la página del issue): se ve si no se está escribiendo.
  useEffect(() => {
    if (editing.current || timer.current) return;
    const text = descriptionText(issue.description);
    if (text.trim() === saved.current) return;
    saved.current = text.trim();
    latest.current = text;
    setDraft(text);
  }, [issue.description]);

  const inflight = useRef<Promise<void>>(Promise.resolve());
  const save = useCallback(() => {
    // En serie: un blur con el guardado del timer en camino no manda lo mismo dos veces.
    inflight.current = inflight.current.then(() => saveNow());
    return inflight.current;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const saveNow = async () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    const next = latest.current.trim();
    if (next === saved.current) return;
    if (next.length > TRACK_MARKDOWN_MAX) {
      setError(tooLarge);
      return;
    }
    const cur = issueRef.current;
    const { res, queued } = await offlineFetch(`/api/track/issues/${cur.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ description: next ? [{ type: 'text', text: next }] : [] }),
      base: cur.updated_at,
      label: `${cur.identifier} ${cur.title}`,
    });
    if (!queued && !res?.ok) {
      setError(saveError);
      return;
    }
    setError(null);
    saved.current = next;
    if (!queued && res?.ok) {
      // La base del próximo guardado es esta versión (sin falsos "editado en otro lado").
      const row = (await res.json().catch(() => null)) as { updated_at?: string } | null;
      if (row?.updated_at) issueRef.current = { ...issueRef.current, updated_at: row.updated_at };
      onSavedRef.current();
    }
  };

  // Cerrar la vista rápida con cambios sin guardar: se mandan igual.
  useEffect(
    () => () => {
      if (!timer.current) return;
      window.clearTimeout(timer.current);
      const next = latest.current.trim();
      if (next === saved.current || next.length > TRACK_MARKDOWN_MAX) return;
      void offlineFetch(`/api/track/issues/${issueRef.current.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ description: next ? [{ type: 'text', text: next }] : [] }),
        keepalive: true,
      });
    },
    [],
  );

  const upload = useCallback(
    async (file: File): Promise<UploadResult | null> => {
      if (file.size > 10 * 1024 * 1024) {
        setError(tooLarge);
        return null;
      }
      const form = new FormData();
      form.append('file', file);
      form.append('inline', '1');
      const res = await fetch(`/api/track/issues/${issueRef.current.id}/attachments`, { method: 'POST', body: form }).catch(() => null);
      if (!res?.ok) return null;
      const row = (await res.json()) as { url: string; filename: string; content_type?: string };
      return { url: row.url, filename: row.filename, image: (row.content_type ?? file.type).startsWith('image/') };
    },
    [tooLarge],
  );

  return (
    <section className="track-peek-desc-edit" aria-label={label}>
      <RichEditor
        value={draft}
        onChange={(md) => {
          latest.current = md;
          setDraft(md);
          if (timer.current) window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => void save(), 1500);
        }}
        ariaLabel={label}
        placeholder={placeholder}
        testId="track-peek-description"
        members={members}
        onUpload={upload}
        onFocus={() => (editing.current = true)}
        onBlur={() => {
          editing.current = false;
          void save();
        }}
        // Esc sale del editor y deja el foco en la vista rápida: otro Esc la cierra.
        onEscape={() => document.querySelector<HTMLElement>('[data-track-peek]')?.focus()}
        className="track-description-editor"
      />
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}

/**
 * Sub-issues en la vista rápida: el estado marca hecho / sin hacer (con ⌘Z)
 * y la fila "+ Agregar sub-issue" crea varios seguidos (Enter el siguiente,
 * Esc cierra), como en el issue.
 */
export function PeekSubIssues({
  parent,
  initial,
  statuses,
  members,
  meId,
}: {
  parent: TrackIssueWithStatus;
  initial: TrackIssueWithStatus[];
  statuses: TrackStatusRow[];
  members: ProjectMember[];
  meId?: string;
}) {
  const t = useTranslations('track.ux.sub');
  const tx = useTranslations('track.ux');
  const ti = useTranslations('track.inline');
  const projectMap = { [parent.project_id]: { id: parent.project_id, name: '', statuses, members } };
  const store = useIssueStore(initial, projectMap, {
    saveError: ti('saveError'),
    createError: ti('createError'),
    noDoneStatus: ti('noDoneStatus'),
    updated: (what, count) => (count === 1 ? tx('undo.updatedOne', { id: what }) : tx('undo.updatedMany', { count })),
  });
  const { setIssues } = store;
  useEffect(() => {
    setIssues(initial);
  }, [initial, setIssues]);
  const [composing, setComposing] = useState(false);
  const [title, setTitle] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const children = store.issues;
  const done = children.filter((c) => isCompletedCategory(c.status_category)).length;
  const changed = () => window.dispatchEvent(new CustomEvent(TRACK_ISSUES_CHANGED));

  const create = async (raw: string) => {
    const titles = raw
      .split('\n')
      .map((l) => l.replace(/^\s*(?:[-*+]|\d+[.)])\s+(\[[ xX]\]\s+)?/, '').trim())
      .filter(Boolean)
      .slice(0, 50);
    // Como en el issue: heredan prioridad, cycle y milestone; el asignado si quien crea es el del padre.
    for (const tt of titles) {
      await store.create(parent.project_id, {
        title: tt,
        parentId: parent.id,
        priority: parent.priority,
        cycleId: parent.cycle_id,
        milestoneId: parent.milestone_id ?? null,
        assigneeId: meId && parent.assignee_id === meId ? meId : null,
      });
    }
    changed();
  };

  return (
    <section className="track-peek-sub" aria-label={t('title')} data-testid="track-peek-sub">
      <p className="track-subissues-progress">
        {children.length > 0 ? (
          <>
            <ProgressRing done={done} total={children.length} /> {t('nested', { done, total: children.length })}
          </>
        ) : (
          t('title')
        )}
      </p>
      <ul className="track-subtask-list" role="list">
        {children.map((c) => {
          const pending = isPendingIssue(c);
          return (
            <li key={c.id} className={`track-subtask-row track-peek-subrow${pending ? ' is-pending' : ''}${isCompletedCategory(c.status_category) ? ' is-completed' : ''}`}>
              <button
                type="button"
                className="track-subtask-status"
                disabled={pending}
                aria-pressed={isCompletedCategory(c.status_category)}
                aria-label={`${c.identifier}: ${c.status_name ?? '–'}`}
                onClick={() => void store.toggleDone(c).then(changed)}
                data-testid="track-peek-sub-toggle"
              >
                <StatusDot color={c.status_color} category={c.status_category} />
              </button>
              <span className="track-identifier track-subtask-id">{c.identifier}</span>
              {pending ? (
                <span className="track-subtask-title">{c.title}</span>
              ) : (
                <Link href={`/app/track/issues/${c.id}`} className="track-subtask-title">
                  {c.title || '–'}
                </Link>
              )}
            </li>
          );
        })}
        {composing ? (
          <li className="track-subtask-row is-composer">
            <span className="track-subtask-status" aria-hidden>
              <StatusDot color={null} category="todo" />
            </span>
            <input
              ref={inputRef}
              className="track-subtask-input"
              value={title}
              placeholder={t('placeholder')}
              aria-label={t('placeholder')}
              maxLength={500}
              autoFocus
              onChange={(e) => setTitle(e.target.value)}
              onPaste={(e) => {
                const text = e.clipboardData.getData('text');
                if (!text.includes('\n')) return;
                e.preventDefault();
                setTitle('');
                void create(text);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  const value = title.trim();
                  if (!value) return;
                  setTitle('');
                  void create(value);
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setComposing(false);
                  setTitle('');
                  window.setTimeout(() => addRef.current?.focus(), 0);
                }
              }}
              onBlur={() => {
                if (!title.trim()) setComposing(false);
              }}
              data-testid="track-peek-subissue-input"
            />
            <span className="track-subtask-hint">{t('hint')}</span>
          </li>
        ) : (
          <li className="track-subtask-row is-add">
            <button ref={addRef} type="button" className="track-subtask-add" onClick={() => setComposing(true)} data-testid="track-peek-subissue-add">
              <span className="track-subtask-add-icon" aria-hidden>
                <TrackIcon name="plus" size={12} />
              </span>
              <span>{t('add')}</span>
            </button>
          </li>
        )}
      </ul>
      {store.error && (
        <p className="ui-error" role="alert">
          {store.error}
        </p>
      )}
    </section>
  );
}
