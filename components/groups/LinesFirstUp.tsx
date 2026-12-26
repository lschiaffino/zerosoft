'use client';

import { useCallback } from 'react';
import FirstUp, { type FirstUpItem } from './wa/FirstUp';
import { pushUrl } from '@/components/app/shallowNav';
import type { ChatDto } from '@/lib/groups';
import { api } from './ui';

/** Cuántos chats sin responder se ordenan. */
const POOL = 200;
/** Sin responder, abiertos y fuera de Archivados, asignados a quien mira o a nadie (los filtros del panel, lib/groups-filters.ts). */
const FILTERS = JSON.stringify({ waiting: 'yes', assignees: ['me', 'none'] });

export function firstUpFromChat(c: ChatDto, me: string): FirstUpItem {
  return {
    id: c.id,
    name: c.name || c.phone,
    kind: c.kind,
    avatar: c.pictureUrl || undefined,
    preview: c.lastMessagePreview,
    waitingSince: c.awaitingSince,
    vip: !!c.vip,
    mine: !!me && c.assignedTo === me,
  };
}

/**
 * "Lo primero" de Lines: de los chats y grupos sin responder que son tuyos o de nadie, los tres que más esperan, en
 * el panel de la derecha sin chat abierto. Abrir uno lo abre en la bandeja sin recargar; Cerrar lo cierra (como E
 * en la lista), con Deshacer.
 */
export default function LinesFirstUp({ me }: { me: string }) {
  const load = useCallback(async () => {
    const p = new URLSearchParams({ f: FILTERS, limit: String(POOL), meta: '0' });
    const r = await api<{ rows: ChatDto[] }>(`/api/groups/chats?${p.toString()}`);
    return r.data && Array.isArray(r.data.rows) ? r.data.rows.map((c) => firstUpFromChat(c, me)) : null;
  }, [me]);
  const setStatus = async (id: string, status: 'open' | 'closed') => !(await api(`/api/groups/chats/${encodeURIComponent(id)}`, { method: 'PATCH', body: { status } })).error;
  const open = (id: string) => {
    const root = window.location.pathname.replace(/\/+$/, '');
    pushUrl(`${root}/${encodeURIComponent(id)}${window.location.search}`);
  };
  return <FirstUp load={load} onOpen={open} onDone={(id) => setStatus(id, 'closed')} onUndo={(id) => setStatus(id, 'open')} doneKind="close" />;
}
