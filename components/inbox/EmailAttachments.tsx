'use client';

import { useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { fileSize } from '@/components/groups/wa/format';
import { EMAIL_SEND_MAX_BYTES } from '@/lib/inbox/attachments-shared';
import { uploadInboxFile } from './ScheduleDialog';

/** Un archivo para mandar con un correo: sube al elegirlo (como el de un programado) y sale con el correo. */
export interface EmailFile {
  key: string;
  name: string;
  type: string;
  size: number;
  url: string;
  state: 'uploading' | 'ready' | 'failed';
}

const MAX_FILES = 10;

/**
 * Borra en el servidor lo subido que no se va a mandar (lo sacó de la lista, cerró el correo o cambió de chat).
 * keepalive: sale aunque la página se esté yendo. Lo que no llegue lo barre el cron (lib/inbox/compose-uploads.ts).
 */
function discardUploads(urls: string[]): void {
  if (!urls.length) return;
  void fetch('/api/inbox/upload', { method: 'DELETE', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ urls }), keepalive: true }).catch(() => null);
}

/**
 * Los adjuntos de un correo que se está escribiendo (el campo de respuesta y "Correo nuevo"). `onError` recibe el
 * código para mostrar (too_large, upload_failed, attachments_too_large).
 */
export function useEmailAttachments(onError: (code: string) => void) {
  const [files, setFiles] = useState<EmailFile[]>([]);
  // Lo elegido hasta ahora, también lo de una elección anterior que todavía no se dibujó (dos elecciones seguidas).
  const current = useRef<EmailFile[]>([]);
  current.current = files;
  // Las claves que siguen en la lista: una subida que termina después de que la sacaron se borra enseguida.
  const live = useRef(new Set<string>());
  // Lo que está saliendo (esperando "Deshacer" o en el pedido): no se borra aunque la pantalla se vaya; si el envío
  // no sale, queda para el barrido del cron.
  const sending = useRef(new Set<string>());
  // Al irse (otro chat, se cierra la pantalla): lo subido y no mandado se borra.
  useEffect(
    () => () => {
      discardUploads(current.current.filter((f) => f.state === 'ready' && f.url && !sending.current.has(f.url)).map((f) => f.url));
      live.current.clear();
    },
    [],
  );
  const add = (list: FileList | File[] | null) => {
    if (!list?.length) return;
    const have = current.current;
    const all = Array.from(list);
    if (have.length + all.length > MAX_FILES) onError('attachments_too_many');
    const picked = all.slice(0, Math.max(0, MAX_FILES - have.length));
    const total = have.reduce((n, f) => n + f.size, 0) + picked.reduce((n, f) => n + f.size, 0);
    if (total > EMAIL_SEND_MAX_BYTES) {
      onError('attachments_too_large');
      return;
    }
    current.current = [...have, ...picked.map((f) => ({ key: '', name: f.name, type: f.type, size: f.size, url: '', state: 'uploading' as const }))];
    for (const file of picked) {
      const key = Math.random().toString(36).slice(2, 10);
      live.current.add(key);
      setFiles((cur) => [...cur, { key, name: file.name, type: file.type || 'application/octet-stream', size: file.size, url: '', state: 'uploading' }]);
      uploadInboxFile(file)
        .then((up) => {
          if (!live.current.has(key)) return discardUploads([up.url]);
          setFiles((cur) => cur.map((f) => (f.key === key ? { ...f, url: up.url, state: 'ready' } : f)));
        })
        .catch((err: unknown) => {
          setFiles((cur) => cur.map((f) => (f.key === key ? { ...f, state: 'failed' } : f)));
          onError(err instanceof Error && err.message === 'too_large' ? 'too_large' : 'upload_failed');
        });
    }
  };
  return {
    files,
    add,
    /** Sacar uno de la lista: si ya subió, se borra en el servidor. */
    remove: (key: string) => {
      live.current.delete(key);
      const f = current.current.find((x) => x.key === key);
      if (f?.url) discardUploads([f.url]);
      setFiles((cur) => cur.filter((x) => x.key !== key));
    },
    /** Después de mandar: el servidor ya los borró, solo se vacía la lista. */
    clear: () => {
      live.current.clear();
      current.current = [];
      setFiles([]);
    },
    /** Empieza a salir con estos archivos (hasta que termine, ninguno se borra desde la pantalla). */
    sendingStart: (urls: string[]) => {
      for (const u of urls) sending.current.add(u);
    },
    /** Terminó de salir (o se deshizo): lo que no salió vuelve a poder borrarse. */
    sendingEnd: () => sending.current.clear(),
    /** El correo se cierra sin mandar: lo subido se borra en el servidor y la lista queda vacía. */
    discard: () => {
      discardUploads(current.current.filter((f) => f.url && !sending.current.has(f.url)).map((f) => f.url));
      live.current.clear();
      current.current = [];
      setFiles([]);
    },
    full: files.length >= MAX_FILES,
    uploading: files.some((f) => f.state === 'uploading'),
    /** Alguno no subió: no se manda hasta sacarlo (no sale un correo sin un archivo que la persona ve en la lista). */
    failed: files.some((f) => f.state === 'failed'),
    /** Lo que va en el pedido: los que ya subieron. */
    payload: files.filter((f) => f.state === 'ready').map((f) => ({ url: f.url, name: f.name, type: f.type })),
  };
}

export type EmailAttachmentsState = ReturnType<typeof useEmailAttachments>;

/** El botón de adjuntar (con su selector de archivos escondido). */
export function AttachButton({ state, disabled, className = 'btn btn-ghost btn-sm btn-icon' }: { state: EmailAttachmentsState; disabled?: boolean; className?: string }) {
  const t = useTranslations('inbox.composer');
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        data-testid="compose-attach-input"
        onChange={(e) => {
          state.add(e.target.files);
          e.target.value = '';
        }}
      />
      <button type="button" className={`${className} ib-attach-btn`} aria-label={t('attach')} title={t('attach')} disabled={disabled || state.full} onClick={() => input.current?.click()}>
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden>
          <path d="M21 11.5l-8.6 8.6a5 5 0 0 1-7.1-7.1l8.6-8.6a3.5 3.5 0 0 1 5 5l-8.6 8.6a2 2 0 0 1-2.8-2.8l7.9-7.9" />
        </svg>
      </button>
    </>
  );
}

/** Los archivos elegidos: nombre, tamaño (o "Subiendo…", "No se subió") y sacar. */
export function AttachmentList({ state, disabled }: { state: EmailAttachmentsState; disabled?: boolean }) {
  const t = useTranslations('inbox.composer');
  const locale = useLocale();
  if (!state.files.length) return null;
  return (
    <ul className="ib-compose-files" aria-label={t('attachments')} data-testid="compose-attachments">
      {state.files.map((f) => (
        <li key={f.key} className={`ib-compose-file is-${f.state}`}>
          <span className="ib-compose-file-name" title={f.name}>
            {f.name}
          </span>
          <span className="ib-dim ib-compose-file-meta">{f.state === 'uploading' ? t('attachmentUploading') : f.state === 'failed' ? t('attachmentFailed') : fileSize(f.size, locale)}</span>
          <button type="button" className="btn btn-ghost btn-sm btn-icon ib-compose-file-remove" aria-label={t('attachmentRemove', { name: f.name })} disabled={disabled} onClick={() => state.remove(f.key)}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
              <path d="M6 6l12 12M18 6L6 18" />
            </svg>
          </button>
        </li>
      ))}
    </ul>
  );
}
