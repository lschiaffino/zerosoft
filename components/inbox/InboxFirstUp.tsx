'use client';

import { useCallback } from 'react';
import FirstUp, { type FirstUpItem } from '@/components/groups/wa/FirstUp';
import type { ThreadDto } from '@/lib/inbox/types';
import { api } from './api';
import { chatName, previewText } from './wa/util';

/** Cuántos de "Por responder" se ordenan (la vista ya deja afuera grupos, boletines y lo interno). */
const POOL = 100;

export function firstUpFromThread(th: ThreadDto): FirstUpItem {
  return {
    id: th.id,
    name: chatName(th, '') || th.handle || th.title,
    kind: th.kind === 'group' ? 'group' : 'dm',
    avatar: th.avatar || undefined,
    preview: previewText(th.preview),
    waitingSince: th.lastMessageAt,
    vip: !!th.vip,
  };
}

/**
 * "Lo primero" de Inbox: de la vista Por responder (del número elegido, si hay uno), los tres chats y correos que más
 * te esperan, en el panel vacío de la derecha. Hecho los saca de la bandeja, con Deshacer.
 */
export default function InboxFirstUp({
  account,
  onOpen,
  onDone,
  onUndo,
}: {
  account: string;
  onOpen: (id: string) => void;
  onDone: (id: string) => Promise<boolean>;
  onUndo: (id: string) => Promise<boolean>;
}) {
  const load = useCallback(async () => {
    const p = new URLSearchParams({ view: 'reply', cursor: '', limit: String(POOL) });
    if (account) p.set('account', account);
    const r = await api<{ threads: ThreadDto[] }>(`/api/inbox/threads?${p.toString()}`);
    return r.ok && Array.isArray(r.data.threads) ? r.data.threads.map(firstUpFromThread) : null;
  }, [account]);
  return <FirstUp key={account} load={load} onOpen={onOpen} onDone={onDone} onUndo={onUndo} doneKind="done" />;
}
