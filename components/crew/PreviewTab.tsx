'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { PREVIEW_PORTS, isPreviewPort, type WorkspaceDto, type WorkspacePreview } from '@/lib/crew/types';
import { previewSandbox } from '@/lib/crew/preview-host';
import { api, useErrorText } from './ui';

/**
 * La pestaña Vista previa de un workspace: el dev server que corre en la VM, por el puerto que elijas, dentro de la
 * página. Es privada: el marco carga el proxy de zerosoft en su propio host (lib/crew/preview-proxy.ts) con un pase de
 * un minuto que da la API solo a la dueña; la dirección de la VM nunca llega al navegador. Cada carga del marco pide
 * un pase nuevo. Nada va a la base; se pregunta a la VM al hacerse visible.
 */
export default function PreviewTab({ ws, visible }: { ws: WorkspaceDto; visible: boolean }) {
  const t = useTranslations('crew.ide.preview');
  const errorText = useErrorText();
  const [preview, setPreview] = useState<WorkspacePreview | null>(null);
  const [configured, setConfigured] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [port, setPort] = useState(String(PREVIEW_PORTS.suggested));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  // Recargar el marco sin perder la dirección.
  const [frame, setFrame] = useState(0);
  // Lo que muestra el marco ahora (para no recargarlo al volver a la pestaña).
  const shown = useRef<WorkspacePreview | null>(null);

  // Sin `fresh`, un marco que ya muestra el mismo puerto queda como está (volver a la pestaña no lo recarga).
  const load = useCallback(
    async (fresh = false) => {
      const r = await api<{ preview: WorkspacePreview | null; configured: boolean }>(`/api/crew/workspaces/${ws.id}/preview`);
      setLoaded(true);
      if (!r.ok) return setError(errorText(r.data.error));
      setError('');
      setConfigured(r.data.configured !== false);
      const next = r.data.preview;
      if (next) setPort(String(next.port));
      const prev = shown.current;
      if (!fresh && prev && next && prev.port === next.port && prev.url && next.url) return;
      shown.current = next;
      setPreview(next);
      setFrame((f) => f + 1);
    },
    [ws.id, errorText],
  );

  useEffect(() => {
    if (visible && ws.status === 'ready') void load();
  }, [visible, ws.status, load]);

  const save = async (next: number | null) => {
    if (busy) return;
    setBusy(true);
    setError('');
    const r = await api<{ preview: WorkspacePreview | null; configured: boolean }>(`/api/crew/workspaces/${ws.id}/preview`, { method: 'PUT', json: { port: next } });
    setBusy(false);
    if (!r.ok) return setError(errorText(r.data.error));
    shown.current = r.data.preview;
    setPreview(r.data.preview);
    setFrame((f) => f + 1);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = Number(port);
    if (!isPreviewPort(n)) return setError(t('badPort', { min: PREVIEW_PORTS.min, max: PREVIEW_PORTS.max }));
    // El mismo puerto: solo recargar el marco con un pase nuevo (la VM ya lo muestra).
    if (preview?.port === n) return void load(true);
    void save(n);
  };

  // Abrir en otra pestaña: con un pase nuevo (el del marco ya se usó). La ventana se abre en el clic, así el
  // navegador no la bloquea, y después va a la entrada.
  const openTab = async () => {
    const win = window.open('about:blank', '_blank');
    const r = await api<{ preview: WorkspacePreview | null }>(`/api/crew/workspaces/${ws.id}/preview`);
    const url = r.ok ? r.data.preview?.url : '';
    if (!win) return;
    if (!url || !/^https?:/.test(url)) return win.close();
    win.opener = null;
    win.location.href = url;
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
          <button type="submit" className="btn btn-primary" disabled={busy || !loaded || !configured} data-testid="crew-preview-show">
            {preview && String(preview.port) === port ? t('reload') : t('show')}
          </button>
          {preview && (
            <>
              {web && (
                <button type="button" className="btn" onClick={() => void openTab()} data-testid="crew-preview-open">
                  {t('open')}
                </button>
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
      {loaded && !configured && (
        <p className="ui-help cw-preview-note" data-testid="crew-preview-not-configured">
          {t('notConfigured')}
        </p>
      )}
      {preview && web ? (
        <>
          <p className="ui-help cw-preview-note" data-testid="crew-preview-private">
            {t('privateNote')}
          </p>
          <iframe
            key={frame}
            className="cw-preview-frame"
            src={preview.url}
            title={t('frameTitle', { port: preview.port })}
            sandbox={previewSandbox(preview.sameSite)}
            referrerPolicy="no-referrer"
            allow="clipboard-write"
            data-testid="crew-preview-frame"
          />
        </>
      ) : (
        loaded && configured && <p className="cw-review-empty">{t('emptyBody')}</p>
      )}
    </div>
  );
}
