'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import { isMarkdownPath, type RepoFile } from '@/lib/crew/files';
import { renderTrackMarkdown } from '@/lib/track-markdown';
import type { WorkspaceDto } from '@/lib/crew/types';
import { api, useErrorText } from './ui';
import PdfView from './PdfView';

/** Cuántos archivos se muestran a la vez (el filtro achica la lista). */
const SHOWN = 500;

interface FilesState {
  files: string[] | null;
  more: number;
  filter: string;
  open: RepoFile | null;
  draft: string;
  mode: 'edit' | 'preview';
}

/**
 * Lo abierto por workspace, fuera del componente: pasar a teléfono (un panel a la vez) o mover la pestaña de panel la
 * vuelve a montar, y no se tiene que perder el archivo ni lo que se estaba escribiendo. Solo en memoria de la página.
 */
const kept = new Map<string, FilesState>();

/**
 * La pestaña Archivos de un workspace: los archivos del repo en la VM con un filtro, y el elegido a la derecha. Los de
 * texto se editan y se guardan (Cmd/Ctrl+S) sin pisar lo que el agente haya cambiado mientras tanto; los Markdown
 * tienen Vista previa (el mismo render seguro de Track), las imágenes se ven y los PDFs se dibujan con pdf.js. Todo se lee de la VM al abrirlo; nada va
 * a la base. En el teléfono se ve la lista o el archivo, con un botón para volver.
 */
export default function FilesTab({ ws, visible }: { ws: WorkspaceDto; visible: boolean }) {
  const t = useTranslations('crew.ide.files');
  const f = useFormatter();
  const errorText = useErrorText();
  const prev = kept.get(ws.id);
  const [files, setFiles] = useState<string[] | null>(prev?.files ?? null);
  const [more, setMore] = useState(prev?.more ?? 0);
  const [filter, setFilter] = useState(prev?.filter ?? '');
  const [open, setOpen] = useState<RepoFile | null>(prev?.open ?? null);
  const [opening, setOpening] = useState('');
  const [draft, setDraft] = useState(prev?.draft ?? '');
  const [mode, setMode] = useState<'edit' | 'preview'>(prev?.mode ?? 'edit');
  const [busy, setBusy] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState('');
  const loadedFor = useRef(prev?.files ? ws.id : '');

  useEffect(() => {
    kept.set(ws.id, { files, more, filter, open, draft, mode });
  }, [ws.id, files, more, filter, open, draft, mode]);

  const dirty = open?.kind === 'text' && draft !== (open.text ?? '');

  const loadList = useCallback(async () => {
    const r = await api<{ files: string[]; more: number }>(`/api/crew/workspaces/${ws.id}/files`);
    if (!r.ok) return setError(errorText(r.data.error));
    setFiles(r.data.files);
    setMore(r.data.more);
  }, [ws.id, errorText]);

  useEffect(() => {
    if (!visible || ws.status !== 'ready' || loadedFor.current === ws.id) return;
    loadedFor.current = ws.id;
    void loadList();
  }, [visible, ws.status, ws.id, loadList]);

  const openFile = async (path: string, force = false) => {
    if (!force && dirty && open && !window.confirm(t('unsaved', { file: open.path }))) return;
    setOpening(path);
    setError('');
    setSaved(false);
    const r = await api<{ file: RepoFile }>(`/api/crew/workspaces/${ws.id}/files?path=${encodeURIComponent(path)}`);
    setOpening('');
    if (!r.ok) return setError(errorText(r.data.error));
    setOpen(r.data.file);
    setDraft(r.data.file.text ?? '');
    setMode(isMarkdownPath(path) && r.data.file.kind === 'text' ? 'preview' : 'edit');
  };

  const save = async () => {
    if (!open || open.kind !== 'text' || !dirty || busy) return;
    setBusy(true);
    setError('');
    const r = await api<{ sha: string }>(`/api/crew/workspaces/${ws.id}/files`, { method: 'PUT', json: { path: open.path, content: draft, base: open.sha } });
    setBusy(false);
    if (!r.ok) return setError(errorText(r.data.error));
    setOpen({ ...open, text: draft, sha: r.data.sha, size: new TextEncoder().encode(draft).length });
    setSaved(true);
  };

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 's') {
      e.preventDefault();
      e.stopPropagation();
      void save();
    }
  };

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    const list = files ?? [];
    return (q ? list.filter((p) => p.toLowerCase().includes(q)) : list).slice(0, SHOWN);
  }, [files, filter]);

  const html = useMemo(() => (open?.kind === 'text' && mode === 'preview' ? renderTrackMarkdown(draft) : ''), [open, mode, draft]);
  const size = (n: number) => (n >= 1024 * 1024 ? `${f.number(n / 1024 / 1024, { maximumFractionDigits: 1 })} MB` : `${f.number(Math.ceil(n / 1024))} KB`);

  return (
    <div className="cw-files" data-testid="crew-files" data-open={open ? 'true' : 'false'}>
      <nav className="cw-files-list" aria-label={t('label')}>
        <input
          className="input"
          type="search"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder={t('filter')}
          aria-label={t('filter')}
          data-testid="crew-files-filter"
        />
        {files === null && !error && <p className="ui-help">{t('loading')}</p>}
        {files !== null && !shown.length && <p className="ui-help">{t('empty')}</p>}
        <ul data-testid="crew-files-items">
          {shown.map((p) => (
            <li key={p}>
              <button
                type="button"
                className="cw-files-item cw-mono"
                aria-current={open?.path === p ? 'true' : undefined}
                onClick={() => void openFile(p)}
                title={p}
                data-path={p}
                data-testid="crew-files-item"
              >
                {p}
              </button>
            </li>
          ))}
        </ul>
        {(more > 0 || (files?.length ?? 0) > SHOWN) && !filter && <p className="ui-help">{t('more', { n: Math.min(SHOWN, files?.length ?? 0) })}</p>}
      </nav>
      <section className="cw-files-view" aria-live="polite">
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
        {!open && <p className="cw-review-empty">{opening ? t('loading') : t('pick')}</p>}
        {open && (
          <>
            <div className="cw-files-bar">
              <button type="button" className="btn cw-files-back" onClick={() => (!dirty || window.confirm(t('unsaved', { file: open.path }))) && setOpen(null)} data-testid="crew-files-back">
                {t('back')}
              </button>
              <span className="cw-files-path cw-mono" data-testid="crew-files-path">
                {open.path}
              </span>
              {open.kind === 'text' && isMarkdownPath(open.path) && (
                <div className="cw-seg" role="group">
                  <button type="button" className="btn" aria-pressed={mode === 'edit'} onClick={() => setMode('edit')} data-testid="crew-files-edit">
                    {t('edit')}
                  </button>
                  <button type="button" className="btn" aria-pressed={mode === 'preview'} onClick={() => setMode('preview')} data-testid="crew-files-preview">
                    {t('preview')}
                  </button>
                </div>
              )}
              {open.kind === 'text' && (
                <div className="cw-actions">
                  {saved && !dirty && (
                    <span className="ui-help" data-testid="crew-files-saved">
                      {t('saved')}
                    </span>
                  )}
                  {dirty && (
                    <button type="button" className="btn" onClick={() => setDraft(open.text ?? '')} data-testid="crew-files-revert">
                      {t('revert')}
                    </button>
                  )}
                  <button type="button" className="btn" onClick={() => void openFile(open.path, true)} disabled={busy} data-testid="crew-files-reload">
                    {t('reload')}
                  </button>
                  <button type="button" className="btn btn-primary" onClick={() => void save()} disabled={!dirty || busy} data-testid="crew-files-save">
                    {t('save')}
                  </button>
                </div>
              )}
            </div>
            {open.kind === 'text' && mode === 'edit' && (
              <textarea
                className="input cw-mono cw-files-editor"
                value={draft}
                onChange={(e) => {
                  setDraft(e.target.value);
                  setSaved(false);
                }}
                onKeyDown={onKey}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                wrap="off"
                aria-label={t('editor', { file: open.path })}
                data-testid="crew-files-editor"
              />
            )}
            {open.kind === 'text' && mode === 'preview' && (
              <div className="cw-files-md" data-testid="crew-files-md" dangerouslySetInnerHTML={{ __html: html }} />
            )}
            {open.kind === 'image' && open.dataUrl && (
              <div className="cw-files-img">
                {/* eslint-disable-next-line @next/next/no-img-element -- data: URL leída de la VM, no pasa por el optimizador */}
                <img src={open.dataUrl} alt={open.path} data-testid="crew-files-image" />
                <p className="ui-help">{size(open.size)}</p>
              </div>
            )}
            {open.kind === 'pdf' && open.dataUrl && (
              <>
                <div className="cw-files-bar">
                  <span className="ui-help">{size(open.size)}</span>
                  <a className="btn" href={open.dataUrl} download={open.path.split('/').pop()} data-testid="crew-files-download">
                    {t('download')}
                  </a>
                </div>
                <PdfView key={open.sha} dataUrl={open.dataUrl} label={open.path} />
              </>
            )}
            {open.kind === 'binary' && <p className="cw-review-empty">{t('binary')}</p>}
            {open.kind === 'too_large' && <p className="cw-review-empty">{t('tooLarge', { size: size(open.size) })}</p>}
          </>
        )}
      </section>
    </div>
  );
}
