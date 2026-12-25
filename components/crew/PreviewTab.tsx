'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { PREVIEW_PORTS, isPreviewPort, type WorkspaceDto, type WorkspacePreview } from '@/lib/crew/types';
import { api, useErrorText } from './ui';

/**
 * La pestaña Vista previa de un workspace: el dev server que corre en la VM, por el puerto que elijas, dentro de la
 * página (como el navegador de Orca). Exponer el puerto lo hace público mientras está prendido: la persona lo prende
 * con un botón, ve el aviso y lo apaga con otro. Nada va a la base; se pregunta a la VM al hacerse visible.
 */
export default function PreviewTab({ ws, visible }: { ws: WorkspaceDto; visible: boolean }) {
  const t = useTranslations('crew.ide.preview');
  const errorText = useErrorText();
  const [preview, setPreview] = useState<WorkspacePreview | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [port, setPort] = useState(String(PREVIEW_PORTS.suggested));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Recargar el marco sin perder la dirección.
  const [frame, setFrame] = useState(0);

  const load = useCallback(async () => {
    const r = await api<{ preview: WorkspacePreview | null }>(`/api/crew/workspaces/${ws.id}/preview`);
    setLoaded(true);
    if (!r.ok) return setError(errorText(r.data.error));
    setError('');
    setPreview(r.data.preview);
    if (r.data.preview) setPort(String(r.data.preview.port));
  }, [ws.id, errorText]);

  useEffect(() => {
    if (visible && ws.status === 'ready') void load();
  }, [visible, ws.status, load]);

  const save = async (next: number | null) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const r = await api<{ preview: WorkspacePreview | null }>(`/api/crew/workspaces/${ws.id}/preview`, { method: 'PUT', json: { port: next } });
    setBusy(false);
    if (!r.ok) return setError(errorText(r.data.error));
    setPreview(r.data.preview);
    setFrame((f) => f + 1);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(port);
    if (!isPreviewPort(n)) return setError(t('badPort', { min: PREVIEW_PORTS.min, max: PREVIEW_PORTS.max }));
    // El mismo puerto: solo recargar el marco (la VM ya lo expone).
    if (preview?.port === n) return setFrame((f) => f + 1);
    void save(n);
  };

  const web = preview && /^https?:/.test(preview.url);

  return (
    <div className="cw-preview" data-testid="crew-preview" data-port={preview?.port ?? ''}>
      <form className="cw-preview-bar" onSubmit={submit}>
        <label className="cw-preview-port">
          <span className="label">{t('port')}</span>
          <input
            className="input cw-mono"
            inputMode="numeric"
            value={port}
            onChange={(e) => setPort(e.target.value.replace(/[^0-9]/g, '').slice(0, 5))}
            name="port"
            autoComplete="off"
            data-testid="crew-preview-port"
          />
        </label>
        <div className="cw-actions">
          <button type="submit" className="btn btn-primary" disabled={busy || !loaded} data-testid="crew-preview-show">
            {preview && String(preview.port) === port ? t('reload') : t('show')}
          </button>
          {preview && (
            <>
              {web && (
                <a className="btn" href={preview.url} target="_blank" rel="noopener noreferrer" data-testid="crew-preview-open">
                  {t('open')}
                </a>
              )}
              <button type="button" className="btn" disabled={busy} onClick={() => void save(null)} data-testid="crew-preview-stop">
                {t('stop')}
              </button>
            </>
          )}
        </div>
      </form>
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
      {preview ? (
        <>
          <p className="ui-help cw-preview-note" data-testid="crew-preview-public">
            {t('publicNote')}
          </p>
          <iframe
            key={`${preview.url}:${frame}`}
            className="cw-preview-frame"
            src={preview.url}
            title={t('frameTitle', { port: preview.port })}
            sandbox="allow-scripts allow-forms allow-same-origin allow-popups allow-modals"
            referrerPolicy="no-referrer"
            data-testid="crew-preview-frame"
          />
        </>
      ) : (
        loaded && <p className="cw-review-empty">{t('emptyBody')}</p>
      )}
    </div>
  );
}
