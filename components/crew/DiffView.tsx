'use client';

import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { LIMITS, clip, noteKey, parsePatch, type DiffLine, type DiffNote } from '@/lib/crew/types';

type CodeLine = DiffLine & { kind: 'add' | 'del' | 'ctx' };

/** La línea de una nota: las agregadas y de contexto con la numeración nueva, las borradas con la vieja. */
function lineNo(l: CodeLine): number {
  return (l.kind === 'del' ? l.oldNo : l.newNo) ?? 0;
}

/**
 * El diff de una tarea, archivo por archivo, con números de línea viejos y nuevos. Cada archivo se pliega
 * (<details>, abierto por defecto). Las líneas largas hacen scroll dentro de su archivo, nunca en la página.
 *
 * Con `onNotes` (la dueña, con la tarea terminada) cada línea tiene un botón para dejarle una nota al agente, como en
 * la revisión de Orca: la nota queda debajo de la línea y sale con el próximo seguimiento. Sin `onNotes`, solo lectura.
 */
export default function DiffView({
  patch,
  truncated,
  notes = [],
  onNotes,
}: {
  patch: string;
  truncated: boolean;
  notes?: DiffNote[];
  onNotes?: (next: DiffNote[]) => void;
}) {
  const t = useTranslations('crew.diff');
  const tn = useTranslations('crew.notes');
  const files = useMemo(() => parsePatch(patch), [patch]);
  const byKey = useMemo(() => new Map(notes.map((n) => [noteKey(n), n])), [notes]);
  const [editing, setEditing] = useState<{ key: string; note: DiffNote } | null>(null);
  const [draft, setDraft] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const returnTo = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (editing) inputRef.current?.focus();
  }, [editing]);

  if (!files.length) return null;
  const editable = !!onNotes;

  const open = (note: DiffNote, from: HTMLElement) => {
    returnTo.current = from;
    setEditing({ key: noteKey(note), note });
    setDraft(byKey.get(noteKey(note))?.text ?? '');
  };
  const close = () => {
    setEditing(null);
    setDraft('');
    // El foco vuelve a donde estaba (el botón de la línea o Editar), para seguir con el teclado.
    const el = returnTo.current;
    requestAnimationFrame(() => (el?.isConnected ? el.focus() : null));
  };
  const save = () => {
    if (!editing || !onNotes) return;
    const text = draft.trim();
    const rest = notes.filter((n) => noteKey(n) !== editing.key);
    onNotes(text ? [...rest, { ...editing.note, text: clip(text, LIMITS.note) }] : rest);
    close();
  };
  const remove = (key: string) => onNotes?.(notes.filter((n) => noteKey(n) !== key));
  const cols = editable ? 4 : 3;

  return (
    <div className="cw-diff" data-testid="crew-diff">
      {truncated && <p className="ui-help">{t('truncated')}</p>}
      {files.map((f) => (
        <details key={`${f.oldPath}>${f.path}`} className="cw-diff-file" open data-testid="crew-diff-file">
          <summary className="cw-diff-head">
            <span className="cw-diff-path cw-mono">{f.status === 'renamed' ? `${f.oldPath} → ${f.path}` : f.path}</span>
            <span className="cw-diff-kind">{t(`kind.${f.status}`)}</span>
            <span className="cw-stat num">
              <span className="cw-add">+{f.additions}</span> <span className="cw-del">−{f.deletions}</span>
            </span>
          </summary>
          {f.binary ? (
            <p className="cw-diff-note">{t('binary')}</p>
          ) : (
            <div className="cw-diff-scroll" tabIndex={0} role="region" aria-label={f.path}>
              <table className={`cw-diff-table${editable ? ' has-notes' : ''}`}>
                <tbody>
                  {f.lines.map((l, i) => {
                    if (l.kind === 'hunk') {
                      return (
                        <tr key={i} className="cw-dl is-hunk">
                          <td colSpan={cols}>{l.text}</td>
                        </tr>
                      );
                    }
                    const line = l as CodeLine;
                    const no = lineNo(line);
                    const base: DiffNote = { path: f.path, kind: line.kind, line: no, code: clip(line.text, LIMITS.noteCode), text: '' };
                    const key = noteKey(base);
                    const note = byKey.get(key);
                    const isEditing = editing?.key === key;
                    return (
                      <Fragment key={i}>
                        <tr className={`cw-dl is-${line.kind}${note ? ' has-note' : ''}`}>
                          {editable && (
                            <td className="cw-note-gutter">
                              {no > 0 && (
                                <button
                                  type="button"
                                  className="cw-note-add"
                                  aria-label={tn('add', { line: no })}
                                  title={tn('add', { line: no })}
                                  aria-expanded={isEditing}
                                  onClick={(e) => open(base, e.currentTarget)}
                                  data-testid="crew-note-add"
                                >
                                  <span aria-hidden="true">+</span>
                                </button>
                              )}
                            </td>
                          )}
                          <td className="cw-ln num" aria-hidden="true">
                            {line.oldNo ?? ''}
                          </td>
                          <td className="cw-ln num" aria-hidden="true">
                            {line.newNo ?? ''}
                          </td>
                          <td className="cw-code">
                            <span className="sr-only">{line.kind === 'add' ? t('added') : line.kind === 'del' ? t('removed') : ''}</span>
                            <span aria-hidden="true">{line.kind === 'add' ? '+' : line.kind === 'del' ? '−' : ' '}</span>
                            {line.text}
                          </td>
                        </tr>
                        {isEditing ? (
                          <tr className="cw-note-row">
                            <td colSpan={cols}>
                              <form
                                className="cw-note"
                                data-testid="crew-note-form"
                                onSubmit={(e) => {
                                  e.preventDefault();
                                  save();
                                }}
                              >
                                <label className="ui-field">
                                  <span className="label">{tn('label')}</span>
                                  <textarea
                                    ref={inputRef}
                                    className="input cw-note-input"
                                    rows={3}
                                    maxLength={LIMITS.note}
                                    value={draft}
                                    placeholder={tn('placeholder')}
                                    onChange={(e) => setDraft(e.target.value)}
                                    onKeyDown={(e) => {
                                      if (e.key === 'Escape') {
                                        e.preventDefault();
                                        e.stopPropagation();
                                        close();
                                      }
                                      if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
                                        e.preventDefault();
                                        save();
                                      }
                                    }}
                                    data-testid="crew-note-input"
                                  />
                                  <span className="ui-help">{tn('keys')}</span>
                                </label>
                                <div className="cw-note-actions">
                                  <button type="button" className="btn" onClick={close} data-testid="crew-note-cancel">
                                    {tn('cancel')}
                                  </button>
                                  <button type="submit" className="btn btn-primary" disabled={!draft.trim() && !note} data-testid="crew-note-save">
                                    {tn('save')}
                                  </button>
                                </div>
                              </form>
                            </td>
                          </tr>
                        ) : note ? (
                          <tr className="cw-note-row">
                            <td colSpan={cols}>
                              <div className="cw-note" data-testid="crew-note" data-line={no} data-kind={line.kind}>
                                <p className="cw-note-text">
                                  <span className="sr-only">{tn('mine')}: </span>
                                  {note.text}
                                </p>
                                {editable && (
                                  <div className="cw-note-actions">
                                    <button type="button" className="btn" onClick={(e) => open(note, e.currentTarget)} data-testid="crew-note-edit">
                                      {tn('edit')}
                                    </button>
                                    <button type="button" className="btn" onClick={() => remove(key)} data-testid="crew-note-delete">
                                      {tn('delete')}
                                    </button>
                                  </div>
                                )}
                              </div>
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </details>
      ))}
    </div>
  );
}
