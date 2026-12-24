'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { ScheduledDto } from '@/lib/inbox/types';
import WhenPicker, { whenShortcut } from '@/components/ui/WhenPicker';
import { api } from './api';
import { Modal } from './InboxDialogs';

export interface PartMedia {
  url: string;
  name: string;
  type: string;
  /** Nota de voz grabada (sale como nota de voz), con sus segundos. */
  voice?: boolean;
  duration?: number;
}

interface Part {
  key: string;
  body: string;
  delaySec: number;
  media: PartMedia | null;
  uploading: boolean;
}

export interface ScheduleTarget {
  threadId: string;
  channel: 'whatsapp' | 'gmail';
  /** Texto del campo (primer mensaje) al programar uno nuevo. */
  text?: string;
  /** Menciones del texto en un grupo ("@label" → teléfono): salen como mención de WhatsApp. */
  mentions?: Array<{ phone: string; label: string }>;
  /** Editar lo que falta de una secuencia programada. */
  edit?: ScheduledDto[];
  /** Un archivo de la vista previa de adjuntos: va con el primer mensaje (el texto es su pie). */
  file?: File;
  /** Se programó (para cerrar la vista previa de donde vino el archivo). */
  onScheduled?: () => void;
  /** Correo: false, la respuesta sale solo a quien escribió (lo elegido en el campo de respuesta). */
  replyAll?: boolean;
  /** Correo: quienes van en Cco (lo elegido en el campo de respuesta). */
  bcc?: string[];
  /** Correo: el alias "Enviar como" desde el que sale (lo elegido en el campo de respuesta). */
  from?: string;
}

/** Esperas que se ofrecen entre un mensaje y el siguiente, en segundos. */
export const DELAYS = [0, 5, 30, 60, 300, 1800, 3600, 86_400] as const;

let uploadMode: Promise<{ mode: 'blob' | 'server'; maxMedia: number }> | null = null;

/**
 * Sube el archivo de un mensaje programado: directo a Vercel Blob si está
 * (el archivo no pasa por la función) o por /api/inbox/upload.
 */
export async function uploadInboxFile(file: File): Promise<PartMedia> {
  uploadMode ??= fetch('/api/inbox/upload')
    .then((r) => (r.ok ? r.json() : { mode: 'server', maxMedia: 16 * 1024 * 1024 }))
    .catch(() => ({ mode: 'server', maxMedia: 16 * 1024 * 1024 }));
  const cfg = await uploadMode;
  if (file.size > cfg.maxMedia) throw new Error('too_large');
  const type = file.type || 'application/octet-stream';
  if (cfg.mode === 'blob') {
    // Directo al storage, privado (lib/files/direct-upload-client.ts).
    const { directUpload } = await import('@/lib/files/direct-upload-client');
    try {
      const up = await directUpload(file, { purpose: 'inbox-schedule', contentType: type });
      return { url: up.url, name: file.name.slice(0, 200), type };
    } catch {
      throw new Error('upload_failed');
    }
  }
  const form = new FormData();
  form.append('file', file);
  const r = await api<PartMedia>('/api/inbox/upload', { method: 'POST', body: form });
  if (!r.ok) throw new Error(r.data.error ?? 'upload_failed');
  return { url: r.data.url, name: r.data.name, type: r.data.type };
}

const newKey = () => Math.random().toString(36).slice(2, 10);
const blank = (body = '', delaySec = 0): Part => ({ key: newKey(), body, delaySec, media: null, uploading: false });

/**
 * "Enviar más tarde" con varios mensajes: cada uno sale como su propia
 * burbuja, con una espera opcional después del anterior y un archivo
 * (WhatsApp). Abajo, cuándo sale el primero (components/ui/WhenPicker: las
 * opciones del momento con atajos 1, 2, 3… o día y hora a mano). Sirve
 * también para editar lo que falta de una secuencia ya programada.
 */
export default function ScheduleDialog({ target, onClose, onDone }: { target: ScheduleTarget | null; onClose: () => void; onDone: (scheduled: ScheduledDto[], sendAt: string) => void }) {
  const t = useTranslations('inbox.schedule');
  const tw = useTranslations('inbox.when');
  const tc = useTranslations('common.when');
  const te = useTranslations('inbox.errors');
  const [parts, setParts] = useState<Part[]>([blank()]);
  const [initial, setInitial] = useState<string | null>(null);
  const [now, setNow] = useState(() => new Date());
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  // "Cancelar si responde": si la otra persona escribe antes, lo que falta no sale (como las secuencias de Front).
  const [stop, setStop] = useState(false);
  const key = useRef(newKey() + newKey());
  const files = useRef<Record<string, HTMLInputElement | null>>({});
  const attachRef = useRef<(k: string, file: File | undefined) => Promise<void>>(async () => undefined);
  // A quién es cada "@Nombre" del texto (las del campo, o las de la secuencia que se edita): van con cada parte.
  const mentions = useMemo(() => {
    const all = [...(target?.mentions ?? []), ...(target?.edit ?? []).flatMap((s) => s.mentions ?? [])];
    return all.filter((m, i) => all.findIndex((x) => x.phone === m.phone && x.label === m.label) === i).slice(0, 50);
  }, [target]);

  useEffect(() => {
    if (!target) return;
    const n = new Date();
    setNow(n);
    setErr('');
    setBusy(false);
    key.current = newKey() + newKey();
    const open = target.edit?.filter((s) => s.status !== 'sent' && s.status !== 'cancelled') ?? [];
    setStop(open[0]?.stopOnReply ?? false);
    if (open.length) {
      setParts(open.map((s, i) => ({ key: newKey(), body: s.body, delaySec: i === 0 ? 0 : s.delaySec, media: s.mediaUrl ? { url: s.mediaUrl, name: s.mediaName, type: s.mediaType, ...(s.mediaVoice ? { voice: true, duration: s.mediaDuration } : {}) } : null, uploading: false })));
      setInitial(open[0].sendAt);
    } else {
      const first = blank(target.text ?? '');
      setParts([first]);
      setInitial(null);
      // El archivo de la vista previa se sube ya, como si se lo hubiera adjuntado acá.
      if (target.file) void attachRef.current(first.key, target.file);
    }
  }, [target]);

  const editing = !!target?.edit?.length;
  const whatsapp = target?.channel === 'whatsapp';
  const set = (k: string, patch: Partial<Part>) => setParts((ps) => ps.map((p) => (p.key === k ? { ...p, ...patch } : p)));
  const ready = parts.every((p) => !p.uploading) && parts.some((p) => p.body.trim() || p.media) && parts.every((p) => p.body.trim() || p.media);

  const submit = async (at: Date) => {
    if (!target || busy) return;
    if (!ready) {
      setErr(t('emptyPart'));
      return;
    }
    if (at.getTime() <= Date.now() + 30_000) {
      setErr(tc('pastError'));
      return;
    }
    setBusy(true);
    setErr('');
    const payload = parts.map((p, i) => ({
      body: p.body.trim(),
      delaySec: i === 0 ? 0 : p.delaySec,
      media: p.media,
      // El pie de un archivo también menciona (una nota de voz no lleva texto).
      ...(whatsapp && !p.media?.voice && mentions.length ? { mentions } : {}),
    }));
    const sendAt = at.toISOString();
    const r = editing
      ? await api<{ scheduled: ScheduledDto[] }>(`/api/inbox/scheduled/${target.edit![0].id}`, { method: 'PUT', json: { sendAt, parts: payload, stopOnReply: stop } })
      : await api<{ scheduled: ScheduledDto[] }>('/api/inbox/scheduled', { method: 'POST', json: { threadId: target.threadId, sendAt, parts: payload, key: key.current, ...(target.replyAll === false ? { replyAll: false } : {}), ...(target.bcc?.length ? { bcc: target.bcc } : {}), ...(target.from ? { from: target.from } : {}), ...(stop ? { stopOnReply: true } : {}) } });
    setBusy(false);
    if (!r.ok) {
      setErr(te.has(r.data.error ?? '') ? te(r.data.error as string) : te('generic'));
      return;
    }
    onDone(r.data.scheduled, sendAt);
  };

  const attach = async (k: string, file: File | undefined) => {
    if (!file) return;
    set(k, { uploading: true });
    setErr('');
    try {
      const media = await uploadInboxFile(file);
      set(k, { media, uploading: false });
    } catch (e) {
      const code = e instanceof Error ? e.message : 'upload_failed';
      set(k, { uploading: false });
      setErr(te.has(code) ? te(code) : t('uploadFailed'));
    }
  };
  attachRef.current = attach;

  return (
    <Modal open={!!target} title={editing ? t('editTitle') : t('title')} onClose={onClose} wide>
      <div
        className="ui-modal-body ib-when-body ib-plan"
        onKeyDown={(e) => void whenShortcut(e)}
      >
        <ol className="ib-plan-parts" aria-label={t('messages')}>
          {parts.map((p, i) => (
            <li key={p.key} className="ib-plan-part">
              {i > 0 && (
                <div className="ib-plan-delay">
                  <label className="label" htmlFor={`ib-delay-${p.key}`}>
                    {t('waitLabel')}
                  </label>
                  <select id={`ib-delay-${p.key}`} className="select" value={p.delaySec} onChange={(e) => set(p.key, { delaySec: Number(e.target.value) })}>
                    {(DELAYS as readonly number[]).includes(p.delaySec) ? null : <option value={p.delaySec}>{t('delayCustom', { s: p.delaySec })}</option>}
                    {DELAYS.map((d) => (
                      <option key={d} value={d}>
                        {t(`delay.${d}`)}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="ib-plan-row">
                <label className="sr-only" htmlFor={`ib-part-${p.key}`}>
                  {t('messageN', { n: i + 1 })}
                </label>
                <textarea
                  id={`ib-part-${p.key}`}
                  className="textarea ib-plan-text"
                  rows={2}
                  maxLength={4000}
                  autoFocus={i === parts.length - 1 && (i > 0 || !p.body)}
                  placeholder={p.media ? t('captionPlaceholder') : t('messagePlaceholder', { n: i + 1 })}
                  value={p.body}
                  onChange={(e) => set(p.key, { body: e.target.value })}
                />
                {parts.length > 1 && (
                  <button type="button" className="btn btn-ghost btn-sm btn-icon" aria-label={t('removeN', { n: i + 1 })} onClick={() => setParts((ps) => ps.filter((x) => x.key !== p.key))}>
                    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                      <path d="M6 6l12 12M18 6L6 18" />
                    </svg>
                  </button>
                )}
              </div>
              {whatsapp && (
                <div className="ib-plan-file">
                  {p.media ? (
                    <>
                      <span className="ib-media-tag" title={p.media.name}>
                        {t('file', { name: p.media.name })}
                      </span>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => set(p.key, { media: null })}>
                        {t('removeFile')}
                      </button>
                    </>
                  ) : (
                    <>
                      <input ref={(el) => void (files.current[p.key] = el)} type="file" className="sr-only" tabIndex={-1} aria-hidden onChange={(e) => void attach(p.key, e.target.files?.[0])} />
                      <button type="button" className="btn btn-ghost btn-sm" disabled={p.uploading} onClick={() => files.current[p.key]?.click()}>
                        {p.uploading ? t('uploading') : t('attach')}
                      </button>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ol>
        {parts.length < 10 && (
          <button type="button" className="btn btn-secondary btn-sm ib-plan-add" onClick={() => setParts((ps) => [...ps, blank('', 5)])}>
            + {t('addMessage')}
          </button>
        )}
        <label className="ib-row ib-plan-stop">
          <span className="ui-switch">
            <input type="checkbox" role="switch" checked={stop} onChange={(e) => setStop(e.target.checked)} data-testid="ib-schedule-stop-on-reply" />
          </span>
          <span className="ib-plan-stop-text">
            {t('stopOnReply')}
            <span className="ib-dim">{whatsapp ? t('stopOnReplyHintWa') : t('stopOnReplyHint')}</span>
          </span>
        </label>
        <h3 className="label ib-plan-h">{t('whenFirst')}</h3>
        <WhenPicker key={now.getTime()} mode="send" now={now} initial={initial} startCustom={editing} autoFocus={false} disabled={busy || !ready} confirmLabel={editing ? t('save') : t('schedule')} onPick={(iso) => void submit(new Date(iso))} />
        {err && (
          <p className="ib-error" role="alert">
            {err}
          </p>
        )}
      </div>
      <div className="ui-modal-foot">
        <button type="button" className="btn btn-ghost btn-sm" onClick={onClose}>
          {tw('cancel')}
        </button>
      </div>
    </Modal>
  );
}
