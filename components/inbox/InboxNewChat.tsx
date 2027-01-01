'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import NewChatPanel, { type NewChatAction } from '@/components/groups/wa/NewChatPanel';
import { GroupIcon } from '@/components/groups/wa/icons';
import Icon from '@/components/app/icons';
import type { InboxAccountDto, ThreadDto } from '@/lib/inbox/types';
import { waNumberLabel } from './wa/util';
import type { NewChatDirectory, NewChatEntry } from '@/lib/wa-new-chat';
import { api } from './api';

/**
 * "Chat nuevo" de Inbox: el mismo panel que Lines sobre la cuenta de WhatsApp
 * de la persona (con varios números, arriba se elige desde cuál, como en Lines). Elegir un contacto abre su chat (el que ya existe o uno
 * nuevo), "Mandate un mensaje" abre el chat con el propio número, "Grupo
 * nuevo" crea un grupo de WhatsApp acá mismo y "Correo nuevo" (con Gmail
 * conectado) abre el correo de siempre.
 */
export default function InboxNewChat({
  open,
  accounts,
  onClose,
  onOpen,
  onCreated,
  onNewEmail,
  errText,
  preferAccountId,
  startInGroup = false,
}: {
  open: boolean;
  /** Ctrl+Alt+Shift+N: abre en "Agregar participantes" del grupo nuevo (si hay un número conectado). */
  startInGroup?: boolean;
  accounts: InboxAccountDto[];
  /** El número elegido en la lista: el chat nuevo sale de ese (si sigue conectado). */
  preferAccountId?: string;
  onClose: () => void;
  /** Un chat que ya existe. */
  onOpen: (threadId: string) => void;
  /** Un chat recién creado (o traído): va arriba de la lista y se abre. */
  onCreated: (thread: ThreadDto) => void;
  onNewEmail: () => void;
  errText: (code?: string) => string;
}) {
  const t = useTranslations('inboxWa.newChat');
  const was = useMemo(() => accounts.filter((a) => a.kind === 'whatsapp'), [accounts]);
  // El número desde el que se escribe: el primero conectado al abrir (o el primero), cambiable arriba.
  const [accountId, setAccountId] = useState('');
  useEffect(() => {
    if (!open) return;
    const preferred = was.find((a) => a.id === preferAccountId && a.status === 'connected');
    setAccountId((cur) => preferred?.id ?? (was.some((a) => a.id === cur) ? cur : ((was.find((a) => a.status === 'connected') ?? was[0])?.id ?? '')));
  }, [open, was, preferAccountId]);
  const wa = was.find((a) => a.id === accountId) ?? was[0];
  const connected = wa?.status === 'connected';
  const gmail = accounts.some((a) => a.kind === 'gmail' && a.status === 'connected');
  const waId = wa?.id ?? '';

  const load = useCallback(
    async ({ q, cursor, signal }: { q: string; cursor: string | null; signal: AbortSignal }): Promise<NewChatDirectory | null> => {
      const params = new URLSearchParams({ q });
      if (cursor) params.set('cursor', cursor);
      if (waId) params.set('account', waId);
      const r = await api<NewChatDirectory>(`/api/inbox/contacts?${params}`, { signal });
      return r.ok ? r.data : null;
    },
    [waId],
  );

  const start = useCallback(
    async (phone: string): Promise<string | null> => {
      const r = await api<{ thread: ThreadDto }>('/api/inbox/compose', { method: 'POST', json: { channel: 'whatsapp', to: phone, ...(waId ? { accountId: waId } : {}) } });
      if (!r.ok) return errText(r.data.error);
      onCreated(r.data.thread);
      return null;
    },
    [errText, onCreated, waId],
  );

  const createGroup = useCallback(
    async (name: string, phones: string[]): Promise<string | null> => {
      const r = await api<{ thread: ThreadDto }>('/api/inbox/groups', { method: 'POST', json: { name, phones, ...(waId ? { accountId: waId } : {}) } });
      if (!r.ok) return errText(r.data.error);
      onCreated(r.data.thread);
      return null;
    },
    [errText, onCreated, waId],
  );

  const actions = useMemo<NewChatAction[]>(
    () => [
      ...(connected ? [{ key: 'group', label: t('newGroup'), icon: <GroupIcon size={20} />, group: true }] : []),
      ...(gmail ? [{ key: 'email', label: t('newEmail'), icon: <Icon name="inbox" size={18} />, onSelect: onNewEmail }] : []),
    ],
    [connected, gmail, t, onNewEmail],
  );

  return (
    <NewChatPanel
      open={open}
      onClose={onClose}
      sourceKey={wa?.id ?? 'none'}
      load={load}
      canStart={connected}
      actions={actions}
      createGroup={connected ? createGroup : undefined}
      startInGroup={startInGroup && was.some((a) => a.status === 'connected')}
      onPick={async (e: NewChatEntry) => {
        if (e.chatId) {
          onOpen(e.chatId);
          return null;
        }
        return start(e.phone);
      }}
      onPhone={start}
      header={
        was.length > 1 ? (
          <label className="wa-nc-line">
            <span className="wa-nc-line-label">{t('from')}</span>
            <select className="select" value={waId} onChange={(e) => setAccountId(e.target.value)} data-testid="inbox-nc-account">
              {was.map((a) => (
                <option key={a.id} value={a.id}>
                  {waNumberLabel(a)}
                </option>
              ))}
            </select>
          </label>
        ) : null
      }
      notice={
        wa && !connected ? (
          <p className="wa-nc-msg ui-error" role="alert">
            {t('accountOff')}
          </p>
        ) : null
      }
    />
  );
}
