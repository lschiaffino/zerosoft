'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { GroupSettingsDto } from '@/lib/inbox/types';
import { MessageMenu, type MenuItem } from '@/components/groups/wa/Menu';
import { CameraIcon, ClockIcon, PhotoIcon, SendIcon, PencilIcon, Trash } from '@/components/groups/wa/icons';
import { api } from '../api';

const EPHEMERAL = [0, 86_400, 604_800, 7_776_000] as const;

type Patch = { announce?: boolean; locked?: boolean; ephemeral?: number; picture?: { url: string; mimetype: string } | null };
type Result = { settings: GroupSettingsDto; avatar: string };

/** Manda el cambio de ajustes o de foto del grupo a WhatsApp (lib/inbox/wa-group-members.ts). */
async function saveSettings(threadId: string, patch: Patch): Promise<{ ok: true; data: Result } | { ok: false; code: string }> {
  const r = await api<Result>(`/api/inbox/threads/${threadId}/wa`, { method: 'POST', json: { action: 'groupSettings', ...patch } });
  return r.ok ? { ok: true, data: r.data } : { ok: false, code: r.data.error ?? 'generic' };
}

/** ¿La cuenta puede cambiar la info del grupo (foto, mensajes temporales)? Si el grupo deja a todos, o si es admin. */
export function canEditGroupInfo(s: GroupSettingsDto | undefined): boolean {
  if (!s) return false;
  return !s.locked || s.role !== 'member';
}

/**
 * La foto del grupo en la info, como WhatsApp Web: al pasar el mouse dice "Cambiar la foto del grupo" y un clic
 * abre Ver la foto, Subir una foto y (si el servidor puede) Sacar la foto. Sin permiso para cambiarla, solo se ve.
 */
export function GroupPhoto({
  threadId,
  name,
  avatar,
  settings,
  children,
  onView,
  onSaved,
  onToast,
  onError,
}: {
  threadId: string;
  name: string;
  avatar: string;
  settings: GroupSettingsDto;
  /** La foto (Avatar) que se muestra. */
  children: ReactNode;
  onView: () => void;
  onSaved: () => void;
  onToast: (text: string) => void;
  onError: (code: string) => void;
}) {
  const t = useTranslations('inboxWa.groupSettings');
  const w = useTranslations('inboxWa');
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function upload(f: File) {
    if (!/^image\/(png|jpe?g|webp)$/.test(f.type)) {
      onError('invalid_image');
      return;
    }
    setBusy(true);
    const form = new FormData();
    form.append('file', f);
    const res = await fetch('/api/inbox/upload', { method: 'POST', body: form }).catch(() => null);
    const up = ((await res?.json().catch(() => ({}))) ?? {}) as { url?: string; error?: string };
    if (!res?.ok || !up.url) {
      setBusy(false);
      onError(up.error ?? 'upload_failed');
      return;
    }
    const r = await saveSettings(threadId, { picture: { url: up.url, mimetype: f.type } });
    setBusy(false);
    if (!r.ok) onError(r.code);
    else {
      onToast(t('photoSaved'));
      onSaved();
    }
  }

  async function remove() {
    setBusy(true);
    const r = await saveSettings(threadId, { picture: null });
    setBusy(false);
    if (!r.ok) onError(r.code);
    else {
      onToast(t('photoRemoved'));
      onSaved();
    }
  }

  const items: MenuItem[] = [
    ...(avatar ? [{ key: 'view', label: w('viewPhoto'), glyph: <PhotoIcon size={18} />, onSelect: onView }] : []),
    { key: 'upload', label: t('uploadPhoto'), glyph: <CameraIcon size={18} />, onSelect: () => file.current?.click() },
    ...(avatar && settings.canRemovePicture ? [{ key: 'remove', label: t('removePhoto'), glyph: <Trash size={18} />, danger: true, onSelect: () => void remove() }] : []),
  ];

  return (
    <div className="ib-wa-photo-edit" aria-busy={busy || undefined} data-testid="group-photo">
      <MessageMenu
        label={`${t('changePhoto')}: ${name}`}
        items={items}
        className="ib-wa-hero-photo is-editable"
        align="left"
        trigger={
          <>
            {children}
            {/* Siempre en el DOM (se ve con hover o foco): el tamaño de la foto no cambia al pasar el mouse. */}
            <span className="ib-wa-photo-overlay" aria-hidden="true">
              <CameraIcon size={24} />
              <span>{t('changePhoto')}</span>
            </span>
          </>
        }
      />
      <input
        ref={file}
        type="file"
        accept="image/png,image/jpeg,image/webp"
        hidden
        data-testid="group-photo-input"
        aria-label={t('uploadPhoto')}
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = '';
          if (f) void upload(f);
        }}
      />
    </div>
  );
}

/**
 * "Ajustes del grupo" en la pestaña Info, como los permisos del grupo de WhatsApp: si los miembros mandan mensajes,
 * si editan la info y los mensajes temporales. Quién escribe y quién edita los cambia un admin; los mensajes
 * temporales, cualquiera si el grupo deja editar a todos. Cada cambio sale a WhatsApp y deja su aviso en el chat;
 * si WhatsApp lo rechaza vuelve atrás.
 */
export function GroupSettingsCard({
  threadId,
  settings,
  onSaved,
  onToast,
  onError,
}: {
  threadId: string;
  settings: GroupSettingsDto;
  onSaved: () => void;
  onToast: (text: string) => void;
  onError: (code: string) => void;
}) {
  const t = useTranslations('inboxWa.groupSettings');
  const [shown, setShown] = useState(settings);
  const [busy, setBusy] = useState(false);
  // Llegó lo del servidor (o cambió de chat): manda eso.
  useEffect(() => setShown(settings), [settings.announce, settings.locked, settings.ephemeral, settings.role, threadId]); // eslint-disable-line react-hooks/exhaustive-deps
  const admin = shown.role !== 'member';
  const canInfo = admin || !shown.locked;

  async function save(patch: Patch) {
    const before = shown;
    setShown({ ...shown, ...(patch as Partial<GroupSettingsDto>) });
    setBusy(true);
    const r = await saveSettings(threadId, patch);
    setBusy(false);
    if (!r.ok) {
      setShown(before);
      onError(r.code);
      return;
    }
    setShown(r.data.settings);
    onToast(t('saved'));
    onSaved();
  }

  return (
    <section className="ib-wa-card ib-wa-actions ib-wa-group-settings" aria-busy={busy || undefined} data-testid="group-settings">
      <h3 className="ib-wa-card-title">{t('title')}</h3>
      <label className={`ib-wa-row ib-wa-action ib-wa-keep${admin ? '' : ' is-off'}`}>
        <SendIcon size={20} />
        <span className="ib-wa-row-main">
          <span className="ib-wa-row-name is-wrap">{t('membersSend')}</span>
          <span className="ib-wa-muted">{t('membersSendHint')}</span>
        </span>
        <span className="ui-switch">
          <input
            type="checkbox"
            role="switch"
            data-testid="group-members-send"
            checked={!shown.announce}
            disabled={!admin || busy}
            onChange={(e) => void save({ announce: !e.target.checked })}
          />
        </span>
      </label>
      <label className={`ib-wa-row ib-wa-action ib-wa-keep${admin ? '' : ' is-off'}`}>
        <PencilIcon size={20} />
        <span className="ib-wa-row-main">
          <span className="ib-wa-row-name is-wrap">{t('membersEdit')}</span>
          <span className="ib-wa-muted">{t('membersEditHint')}</span>
        </span>
        <span className="ui-switch">
          <input
            type="checkbox"
            role="switch"
            data-testid="group-members-edit"
            checked={!shown.locked}
            disabled={!admin || busy}
            onChange={(e) => void save({ locked: !e.target.checked })}
          />
        </span>
      </label>
      {shown.canEphemeral && (
        <label className={`ib-wa-row ib-wa-action ib-wa-keep${canInfo ? '' : ' is-off'}`}>
          <ClockIcon size={20} />
          <span className="ib-wa-row-main">
            <span className="ib-wa-row-name is-wrap">{t('ephemeral')}</span>
          </span>
          <select
            className="select ib-wa-ephemeral"
            data-testid="group-ephemeral"
            // Una duración que no es de las de WhatsApp (puesta con otra app) se ve como la más cercana de la lista.
            value={EPHEMERAL.reduce((a, b) => (Math.abs(b - shown.ephemeral) < Math.abs(a - shown.ephemeral) ? b : a), 0 as number)}
            disabled={!canInfo || busy}
            onChange={(e) => void save({ ephemeral: Number(e.target.value) })}
          >
            {EPHEMERAL.map((s) => (
              <option key={s} value={s}>
                {t(`ephemeralOptions.${s}`)}
              </option>
            ))}
          </select>
        </label>
      )}
      {!admin && (
        <p className="ib-wa-muted ib-wa-settings-note" data-testid="group-settings-admins-only">
          {t('adminsOnly')}
        </p>
      )}
    </section>
  );
}
