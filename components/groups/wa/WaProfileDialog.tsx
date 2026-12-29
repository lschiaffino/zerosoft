'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal } from '../dialog-kit';
import { CameraIcon, CheckIcon, PencilIcon, Trash } from './icons';
import { formatPhone } from '@/components/inbox/wa/util';
import '@/styles/wa-profile.css';

/** Los topes de WhatsApp (lib/wa-profile.ts). */
const NAME_MAX = 25;
const ABOUT_MAX = 139;
/** La foto sale cuadrada y de 640 px, como la recorta WhatsApp. */
const PHOTO_SIDE = 640;

interface ProfileDto {
  name: string;
  about: string;
  picture: string;
  phone: string;
}

type Field = 'name' | 'about';

const chars = (s: string) => [...s].length;

/** Recorta la foto al centro (cuadrada), la lleva a 640 px y la devuelve como JPEG en base64. */
async function squareJpeg(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('image'));
      el.src = url;
    });
    const side = Math.min(img.naturalWidth, img.naturalHeight);
    if (!side) throw new Error('image');
    const out = Math.min(PHOTO_SIDE, side);
    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('image');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, out, out);
    ctx.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, out, out);
    return canvas.toDataURL('image/jpeg', 0.9).replace(/^data:[^,]*,/, '');
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * El perfil de WhatsApp de una línea (Lines) o de un número (Inbox), como Ajustes › Perfil de WhatsApp Web: la foto
 * (un clic la cambia, y se puede sacar), el nombre que ven los contactos y la info, cada uno con su lápiz. Enter
 * guarda y Esc deja la edición sin cerrar el diálogo. `api`: la ruta de la app (GET lee, POST cambia), con el número
 * en la query.
 */
export default function WaProfileDialog({ open, api, onClose }: { open: boolean; api: string; onClose: () => void }) {
  const t = useTranslations('inboxWa.profile');
  const [profile, setProfile] = useState<ProfileDto | null>(null);
  const [loadError, setLoadError] = useState('');
  const [editing, setEditing] = useState<Field | null>(null);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState<Field | 'photo' | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const file = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const editBtn = useRef<Record<Field, HTMLButtonElement | null>>({ name: null, about: null });

  const errText = useCallback((code: string | undefined) => (code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic')), [t]);

  const load = useCallback(async () => {
    setLoadError('');
    setProfile(null);
    try {
      const r = await fetch(api, { credentials: 'same-origin' });
      const data = (await r.json().catch(() => ({}))) as ProfileDto & { error?: string };
      if (!r.ok) throw new Error(data.error || 'generic');
      setProfile(data);
    } catch (err) {
      setLoadError((err as Error).message || 'generic');
    }
  }, [api]);

  useEffect(() => {
    if (!open) return;
    setEditing(null);
    setError('');
    setStatus('');
    void load();
  }, [open, load]);

  useEffect(() => {
    if (editing) input.current?.focus();
  }, [editing]);

  async function save(patch: Record<string, unknown>, kind: Field | 'photo'): Promise<boolean> {
    setBusy(kind);
    setError('');
    setStatus('');
    try {
      const r = await fetch(api, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify(patch) });
      const data = (await r.json().catch(() => ({}))) as ProfileDto & { error?: string };
      if (!r.ok) {
        setError(errText(data.error));
        return false;
      }
      setProfile(data);
      setStatus(kind !== 'photo' ? t('saved') : patch.picture === null ? t('photoRemoved') : t('photoSaved'));
      return true;
    } catch {
      setError(errText('generic'));
      return false;
    } finally {
      setBusy(null);
    }
  }

  function startEdit(field: Field) {
    if (!profile) return;
    setError('');
    setStatus('');
    setDraft(profile[field]);
    setEditing(field);
  }

  function stopEdit(field: Field) {
    setEditing(null);
    requestAnimationFrame(() => editBtn.current[field]?.focus());
  }

  async function commit(field: Field) {
    if (!profile) return;
    const next = draft.replace(/\s+/g, ' ').trim();
    if (next === profile[field]) return stopEdit(field);
    if (field === 'name' && !next) return setError(errText('name_required'));
    if (await save({ [field]: next }, field)) stopEdit(field);
  }

  async function pick(f: File) {
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) return setError(errText('invalid_image'));
    let data: string;
    try {
      data = await squareJpeg(f);
    } catch {
      return setError(errText('invalid_image'));
    }
    await save({ picture: { data, mimetype: 'image/jpeg' } }, 'photo');
  }

  function field(name: Field, max: number) {
    if (!profile) return null;
    const label = t(name);
    const value = profile[name];
    const isEditing = editing === name;
    const left = max - chars(draft);
    return (
      <div className="wa-profile-field" data-testid={`wa-profile-${name}`}>
        <span className="wa-profile-label" id={`wa-profile-${name}-label`}>
          {label}
        </span>
        {isEditing ? (
          <div className="wa-profile-edit">
            <input
              ref={input}
              className="input wa-profile-input"
              value={draft}
              aria-labelledby={`wa-profile-${name}-label`}
              aria-describedby={`wa-profile-${name}-left`}
              aria-invalid={left < 0 || undefined}
              disabled={busy === name}
              data-testid={`wa-profile-${name}-input`}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  void commit(name);
                } else if (e.key === 'Escape') {
                  // Esc deja la edición; el diálogo sigue abierto.
                  e.preventDefault();
                  e.stopPropagation();
                  stopEdit(name);
                }
              }}
            />
            <span className={`wa-profile-left${left < 0 ? ' is-over' : ''}`} id={`wa-profile-${name}-left`} aria-label={t('left', { count: left })}>
              {left}
            </span>
            <button
              type="button"
              className="wa-profile-icon"
              onClick={() => void commit(name)}
              disabled={busy === name || left < 0}
              aria-label={t('save', { field: label })}
              title={t('save', { field: label })}
              data-testid={`wa-profile-${name}-save`}
            >
              <CheckIcon size={20} />
            </button>
          </div>
        ) : (
          <div className="wa-profile-show">
            <span className={`wa-profile-value${value ? '' : ' is-empty'}`} data-testid={`wa-profile-${name}-value`}>
              {value || (name === 'about' ? t('aboutEmpty') : '')}
            </span>
            <button
              ref={(el) => {
                editBtn.current[name] = el;
              }}
              type="button"
              className="wa-profile-icon"
              onClick={() => startEdit(name)}
              disabled={!!busy}
              aria-label={t('edit', { field: label })}
              title={t('edit', { field: label })}
              data-testid={`wa-profile-${name}-edit`}
            >
              <PencilIcon size={18} />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <Modal
      open={open}
      title={t('title')}
      onClose={onClose}
      busy={!!busy}
      foot={
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={!!busy} data-testid="wa-profile-close">
          {t('close')}
        </button>
      }
    >
      <div className="wa-profile" data-testid="wa-profile" aria-busy={!profile && !loadError ? true : undefined}>
        {!profile && !loadError && (
          <p className="ui-help wa-profile-loading" role="status" data-testid="wa-profile-loading">
            {t('loading')}
          </p>
        )}
        {loadError && (
          <div className="wa-profile-failed" data-testid="wa-profile-load-error">
            <p className="ui-error" role="alert">
              {loadError === 'generic' || loadError === 'send_failed' ? t('loadError') : errText(loadError)}
            </p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              {t('retry')}
            </button>
          </div>
        )}
        {profile && (
          <>
            <div className="wa-profile-photo-row">
              <button
                type="button"
                className="wa-profile-photo"
                onClick={() => file.current?.click()}
                disabled={!!busy}
                aria-label={profile.picture ? t('changePhoto') : t('addPhoto')}
                title={profile.picture ? t('changePhoto') : t('addPhoto')}
                data-testid="wa-profile-photo"
                data-has-photo={profile.picture ? '' : undefined}
              >
                {profile.picture ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={profile.picture} alt={t('photoAlt')} width={160} height={160} data-testid="wa-profile-photo-img" />
                ) : (
                  <span className="wa-profile-photo-empty" aria-hidden="true" />
                )}
                <span className="wa-profile-photo-overlay" aria-hidden="true">
                  <CameraIcon size={24} />
                  <span>{profile.picture ? t('changePhoto') : t('addPhoto')}</span>
                </span>
              </button>
              <input
                ref={file}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                aria-label={t('addPhoto')}
                data-testid="wa-profile-photo-input"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  e.target.value = '';
                  if (f) void pick(f);
                }}
              />
              {profile.picture && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => void save({ picture: null }, 'photo')}
                  disabled={!!busy}
                  data-testid="wa-profile-photo-remove"
                >
                  <Trash size={16} />
                  <span>{t('removePhoto')}</span>
                </button>
              )}
            </div>
            {field('name', NAME_MAX)}
            <p className="ui-help wa-profile-help">{t('nameHelp')}</p>
            {field('about', ABOUT_MAX)}
            {profile.phone && (
              <div className="wa-profile-field" data-testid="wa-profile-phone">
                <span className="wa-profile-label">{t('phone')}</span>
                <span className="wa-profile-value" dir="ltr">
                  {formatPhone(profile.phone)}
                </span>
              </div>
            )}
            <p className="ui-help wa-profile-help">{t('note')}</p>
          </>
        )}
        {error && (
          <p className="ui-error" role="alert" data-testid="wa-profile-error">
            {error}
          </p>
        )}
        <p className="sr-only" role="status" data-testid="wa-profile-status">
          {status}
        </p>
      </div>
    </Modal>
  );
}
