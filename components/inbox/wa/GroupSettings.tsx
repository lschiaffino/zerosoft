'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import type { GroupSettingsDto } from '@/lib/inbox/types';
import GroupPhotoEdit from '@/components/groups/wa/GroupPhotoEdit';
import { ClockIcon, SendIcon, PencilIcon } from '@/components/groups/wa/icons';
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
 * La foto del grupo en la info, como WhatsApp Web (components/groups/wa/GroupPhotoEdit.tsx, igual en Lines): Ver la
 * foto, Subir una foto y (si el servidor puede) Sacar la foto. Sin permiso para cambiarla, solo se ve.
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

  async function upload(f: File) {
    const form = new FormData();
    form.append('file', f);
    const res = await fetch('/api/inbox/upload', { method: 'POST', body: form }).catch(() => null);
    const up = ((await res?.json().catch(() => ({}))) ?? {}) as { url?: string; error?: string };
    if (!res?.ok || !up.url) return onError(up.error ?? 'upload_failed');
    const r = await saveSettings(threadId, { picture: { url: up.url, mimetype: f.type } });
    if (!r.ok) return onError(r.code);
    onToast(t('photoSaved'));
    onSaved();
  }

  async function remove() {
    const r = await saveSettings(threadId, { picture: null });
    if (!r.ok) return onError(r.code);
    onToast(t('photoRemoved'));
    onSaved();
  }

  return (
    <GroupPhotoEdit name={name} hasPhoto={!!avatar} canRemove={!!settings.canRemovePicture} onView={onView} onUpload={upload} onRemove={remove} onInvalid={() => onError('invalid_image')}>
      {children}
    </GroupPhotoEdit>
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
