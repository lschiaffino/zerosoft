'use client';

import { useCallback, useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { LIMITS, type DiffNote, type PrFeedback as Feedback, type WorkspaceDto } from '@/lib/crew/types';
import DiffView from './DiffView';
import { viewedKey } from '@/lib/crew/diff-viewed';
import { sourceLines } from '@/lib/crew/diff-context';
import PrFeedback from './PrFeedback';
import PatchExport from './PatchExport';
import { api, useErrorText } from './ui';

type Diff = { patch: string; truncated: boolean; files: Array<{ path: string; status: string }> };

/**
 * La pestaña Cambios de un workspace: el diff contra la rama base, leído de la VM cuando la abrís o tocás Actualizar.
 * Las notas en líneas son un borrador de este navegador hasta que las mandás: van pegadas a la terminal del agente.
 */
export function ChangesTab({ ws, visible, sendToAgent }: { ws: WorkspaceDto; visible: boolean; sendToAgent: (text: string) => Promise<boolean> }) {
  const t = useTranslations('crew.ide');
  const tn = useTranslations('crew');
  const errorText = useErrorText();
  const [diff, setDiff] = useState<Diff | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notes, setNotes] = useState<DiffNote[]>([]);
  const [sending, setSending] = useState(false);
  const notesKey = `crew-ws-notes:${ws.id}`;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const r = await api<Diff>(`/api/crew/workspaces/${ws.id}/diff`);
    setLoading(false);
    if (r.ok) setDiff(r.data);
    else setError(errorText(r.data.error));
  }, [ws.id, errorText]);

  // Se lee al hacerse visible (cada vez que volvés a la pestaña, por si el agente cambió algo).
  useEffect(() => {
    if (visible) void load();
  }, [visible, load]);

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(notesKey);
      if (raw) setNotes(JSON.parse(raw) as DiffNote[]);
    } catch {
      // sin borrador
    }
  }, [notesKey]);

  const changeNotes = (next: DiffNote[]) => {
    const clean = next.slice(0, LIMITS.notes);
    setNotes(clean);
    try {
      if (clean.length) window.localStorage.setItem(notesKey, JSON.stringify(clean));
      else window.localStorage.removeItem(notesKey);
    } catch {
      // sin almacenamiento: queda en memoria
    }
  };

  const send = async () => {
    if (!notes.length || sending) return;
    setSending(true);
    setError('');
    const r = await api<{ text: string }>(`/api/crew/workspaces/${ws.id}/prompt`, { method: 'POST', json: { notes } });
    if (r.ok && (await sendToAgent(r.data.text))) changeNotes([]);
    else if (!r.ok) setError(errorText(r.data.error));
    setSending(false);
  };

  return (
    <div className="cw-review" data-testid="crew-changes">
      <div className="cw-review-bar">
        <span className="ui-help" role="status" data-testid="crew-changes-summary">
          {loading && !diff ? t('changes.loading') : diff && diff.files.length ? t('changes.files', { n: diff.files.length }) : diff ? t('changes.none') : ''}
        </span>
        <div className="cw-actions">
          {notes.length > 0 && (
            <button type="button" className="btn btn-primary" disabled={sending} onClick={() => void send()} data-testid="crew-notes-send">
              {t('changes.sendNotes', { n: notes.length })}
            </button>
          )}
          <button type="button" className="btn" disabled={loading} onClick={() => void load()} data-testid="crew-changes-refresh">
            {loading ? t('changes.loading') : t('changes.refresh')}
          </button>
        </div>
      </div>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {diff && !diff.files.length && !loading && <p className="cw-review-empty">{t('changes.emptyBody')}</p>}
      {diff && diff.patch && (
        <>
          <PatchExport patch={diff.patch} truncated={diff.truncated} branch={ws.branch} baseBranch={ws.baseBranch} pushed={!!ws.prUrl} />
          <p className="ui-help">{notes.length ? tn('notes.pending', { n: notes.length }) : t('changes.notesHint')}</p>
          <DiffView
            patch={diff.patch}
            truncated={diff.truncated}
            notes={notes}
            onNotes={changeNotes}
            viewedKey={viewedKey('ws', ws.id)}
            loadFile={async (f) => {
              // En la VM está el archivo de ahora: las líneas sin cambios son las mismas, con la numeración nueva.
              const r = await api<{ file: { kind: string; text?: string } }>(`/api/crew/workspaces/${ws.id}/files?path=${encodeURIComponent(f.path)}`);
              if (!r.ok || r.data.file.kind !== 'text' || typeof r.data.file.text !== 'string') throw new Error(r.data.error ?? 'error');
              return { side: 'new', lines: sourceLines(r.data.file.text) };
            }}
          />
        </>
      )}
    </div>
  );
}

/**
 * La pestaña Pull request: abrirlo con lo que hay en el workspace (o subir lo nuevo como otro commit), y traer los
 * checks en rojo y los comentarios para mandárselos al agente.
 */
export function PrTab({
  ws,
  onWorkspace,
  sendToAgent,
}: {
  ws: WorkspaceDto;
  onWorkspace: (w: WorkspaceDto) => void;
  sendToAgent: (text: string) => Promise<boolean>;
}) {
  const t = useTranslations('crew.ide');
  const errorText = useErrorText();
  const [title, setTitle] = useState(ws.name);
  const [draft, setDraft] = useState(false);
  const [busy, setBusy] = useState<'' | 'open' | 'push' | 'load' | 'send'>('');
  const [error, setError] = useState('');
  const [done, setDone] = useState('');
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const open = async (kind: 'open' | 'push') => {
    setBusy(kind);
    setError('');
    setDone('');
    const r = await api<{ workspace: WorkspaceDto }>(`/api/crew/workspaces/${ws.id}/pr`, { method: 'POST', json: kind === 'open' ? { title, draft } : {} });
    setBusy('');
    if (!r.ok) return setError(errorText(r.data.error));
    onWorkspace(r.data.workspace);
    setDone(kind === 'open' ? t('pr.opened') : t('pr.pushed'));
  };

  const load = async () => {
    setBusy('load');
    setError('');
    const r = await api<{ feedback: Feedback }>(`/api/crew/workspaces/${ws.id}/pr-feedback`);
    setBusy('');
    if (!r.ok) return setError(errorText(r.data.error));
    setFeedback(r.data.feedback);
    setPicked(new Set([...r.data.feedback.checks.map((c) => c.id), ...r.data.feedback.comments.map((c) => c.id)]));
  };

  const send = async () => {
    if (!picked.size) return;
    setBusy('send');
    setError('');
    const r = await api<{ text: string }>(`/api/crew/workspaces/${ws.id}/prompt`, { method: 'POST', json: { feedback: [...picked] } });
    if (r.ok) await sendToAgent(r.data.text);
    else setError(errorText(r.data.error));
    setBusy('');
  };

  return (
    <div className="cw-review" data-testid="crew-pr-tab">
      {!ws.prUrl ? (
        <form
          className="ui-fields cw-pr-form"
          onSubmit={(e) => {
            e.preventDefault();
            void open('open');
          }}
        >
          <p className="ui-help">{t('pr.lead', { branch: ws.branch, base: ws.baseBranch })}</p>
          <label className="ui-field">
            <span className="label">{t('pr.title')}</span>
            <input className="input" value={title} maxLength={LIMITS.title} onChange={(e) => setTitle(e.target.value)} name="title" data-testid="crew-pr-title" />
          </label>
          <label className="ui-check">
            <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} />
            <span>{t('pr.draft')}</span>
          </label>
          <div className="cw-actions">
            <button type="submit" className="btn btn-primary" disabled={busy !== ''} data-testid="crew-ws-open-pr">
              {busy === 'open' ? t('pr.opening') : t('pr.open')}
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="cw-review-bar">
            <a className="cw-pr-link" href={ws.prUrl} target="_blank" rel="noopener noreferrer" data-testid="crew-ws-pr-link">
              {t('pr.number', { n: ws.prNumber ?? 0 })}
            </a>
            <button type="button" className="btn" disabled={busy !== ''} onClick={() => void open('push')} data-testid="crew-ws-push">
              {busy === 'push' ? t('pr.pushing') : t('pr.push')}
            </button>
          </div>
          <PrFeedback
            feedback={feedback}
            loading={busy === 'load'}
            picked={picked}
            onLoad={() => void load()}
            onPick={(id, on) =>
              setPicked((cur) => {
                const next = new Set(cur);
                if (on) next.add(id);
                else next.delete(id);
                return next;
              })
            }
          />
          {feedback && picked.size > 0 && (
            <div className="cw-actions">
              <button type="button" className="btn btn-primary" disabled={busy !== ''} onClick={() => void send()} data-testid="crew-pr-feedback-send">
                {t('pr.sendFeedback', { n: picked.size })}
              </button>
            </div>
          )}
        </>
      )}
      {done && (
        <p className="ui-help" role="status" data-testid="crew-pr-done">
          {done}
        </p>
      )}
      {error && (
        <p className="ui-error" role="alert" data-testid="crew-pr-error">
          {error}
        </p>
      )}
    </div>
  );
}
