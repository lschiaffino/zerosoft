'use client';

import { useState, type FormEvent, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { PR_TEXT, type PrTextDraft, type PrTextKind } from '@/lib/crew/types';
import { api, CrewDialog, useErrorText } from './ui';

export interface PrSubmit {
  title?: string;
  body?: string;
  message?: string;
  draft?: boolean;
}

/**
 * Antes de abrir el PR (o de subir los cambios de un seguimiento a uno abierto): el título y la descripción, o el
 * mensaje del commit, para revisar y editar. "Redactar desde los cambios" los pide al modelo, que lee el diff de la
 * tarea; nada se guarda hasta que la persona confirma. Crew suma al final de la descripción la rama y, si la tarea salió
 * de un issue, la línea que lo cierra.
 */
export default function PrDialog({
  taskId,
  kind,
  initialTitle,
  initialBody,
  canWrite,
  busy,
  error,
  onSubmit,
  onClose,
}: {
  taskId: string;
  kind: PrTextKind;
  initialTitle: string;
  initialBody: string;
  canWrite: boolean;
  busy: boolean;
  error: string;
  onSubmit: (input: PrSubmit) => void;
  onClose: () => void;
}) {
  const t = useTranslations('crew.prText');
  const errorText = useErrorText();
  const [title, setTitle] = useState(initialTitle);
  const [body, setBody] = useState(initialBody);
  const [draft, setDraft] = useState(false);
  const [writing, setWriting] = useState(false);
  const [writeError, setWriteError] = useState('');
  const [written, setWritten] = useState(false);
  const commit = kind === 'commit';

  const write = async () => {
    setWriting(true);
    setWriteError('');
    const r = await api<{ draft: PrTextDraft }>(`/api/crew/tasks/${taskId}/pr-text`, { method: 'POST' });
    setWriting(false);
    if (!r.ok) {
      setWriteError(errorText(r.data.error));
      return;
    }
    setTitle(r.data.draft.title);
    setBody(r.data.draft.body);
    setWritten(true);
  };

  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (busy || writing || !title.trim()) return;
    if (commit) onSubmit({ message: body.trim() ? `${title.trim()}\n\n${body.trim()}` : title.trim() });
    else onSubmit({ title: title.trim(), body, draft });
  };
  const submitOnCmdEnter = (e: KeyboardEvent) => {
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      submit();
    }
  };

  const locked = busy || writing;
  return (
    <CrewDialog open title={commit ? t('commitTitle') : t('prTitle')} onClose={() => !busy && onClose()} testId="crew-pr-dialog">
      <form onSubmit={submit}>
        <div className="ui-modal-body ui-fields">
          {canWrite && (
            <div className="cw-pr-write">
              <button type="button" className="btn" onClick={() => void write()} disabled={locked} data-testid="crew-pr-write">
                {writing ? t('writing') : written ? t('rewrite') : t('write')}
              </button>
              <span className="ui-help">{t('writeHint')}</span>
            </div>
          )}
          {writeError && (
            <p className="ui-error" role="alert" data-testid="crew-pr-write-error">
              {writeError}
            </p>
          )}
          <label className="ui-field">
            <span className="label">{commit ? t('subject') : t('title')}</span>
            <input
              className="input"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              onKeyDown={submitOnCmdEnter}
              maxLength={PR_TEXT.title}
              required
              autoFocus
              disabled={locked}
              name="title"
              data-testid="crew-pr-title"
            />
          </label>
          <label className="ui-field">
            <span className="label">{commit ? t('commitBody') : t('body')}</span>
            <textarea
              className="input cw-prompt cw-pr-body"
              rows={commit ? 4 : 10}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onKeyDown={submitOnCmdEnter}
              maxLength={commit ? PR_TEXT.message : PR_TEXT.body}
              disabled={locked}
              name="body"
              data-testid="crew-pr-body"
            />
            {!commit && <span className="ui-help">{t('bodyHint')}</span>}
          </label>
          {!commit && (
            <label className="ui-check">
              <input type="checkbox" checked={draft} onChange={(e) => setDraft(e.target.checked)} disabled={locked} data-testid="crew-pr-draft" />
              <span>{t('draft')}</span>
            </label>
          )}
          {error && (
            <p className="ui-error" role="alert" data-testid="crew-pr-error">
              {error}
            </p>
          )}
        </div>
        <div className="ui-modal-foot cw-dialog-foot">
          <button type="button" className="btn" onClick={onClose} disabled={busy}>
            {t('cancel')}
          </button>
          <button type="submit" className="btn btn-primary" disabled={locked || !title.trim()} data-testid="crew-pr-submit">
            {busy ? (commit ? t('pushing') : t('opening')) : commit ? t('push') : t('open')}
          </button>
        </div>
      </form>
    </CrewDialog>
  );
}
