'use client';

import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { mediaKind, previewToken } from '@/lib/groups-rules';
import { mentionLabels, replaceMentions, type MentionMap } from '@/lib/wa-mentions';
import { labelUnnamedLids } from '@/lib/wa-compose-mentions';

export { Modal, api, useErrorText } from './dialog-kit';

/** El número a proponer: el primero conectado (si no hay, el primero). */
export function defaultNumberId(numbers: ReadonlyArray<{ id: string; status: string }>, prefer?: string | null): string {
  const connected = numbers.filter((n) => n.status === 'connected');
  if (prefer && connected.some((n) => n.id === prefer)) return prefer;
  return connected[0]?.id ?? numbers[0]?.id ?? '';
}

/** Opciones de "Desde el número": los no conectados se ven, con su estado, pero no se pueden elegir. */
export function NumberOptions({ numbers }: { numbers: ReadonlyArray<{ id: string; name: string; phone: string; status: string }> }) {
  const t = useTranslations('groups');
  return (
    <>
      {numbers.map((n) => (
        <option key={n.id} value={n.id} disabled={n.status !== 'connected'}>
          {n.name}
          {n.phone ? ` +${n.phone}` : ''}
          {n.status !== 'connected' ? ` (${t(`numberStatus.${n.status}`)})` : ''}
        </option>
      ))}
    </>
  );
}

/** Texto de una vista previa o adjunto: el nombre del archivo o el tipo traducido (Imagen, Audio...). */
export function useMediaText() {
  const t = useTranslations('groups.media');
  return useCallback(
    (input: { preview?: string; media?: { type: string; name: string; kind?: string; ptt?: boolean } | null }) => {
      const m = input.media;
      if (m) return m.name || t(m.ptt || m.kind === 'voice' ? 'voice' : m.kind === 'sticker' ? 'sticker' : mediaKind(m.type));
      const tok = previewToken(input.preview ?? '');
      return tok ? t(tok) : input.preview ?? '';
    },
    [t],
  );
}

export { useRelativeTime } from './relative-time';

export function formatMinutes(min: number | null | undefined, t: (k: string, v?: Record<string, number>) => string): string {
  if (min == null) return '—';
  if (min < 60) return t('min', { n: min });
  if (min < 60 * 24) return t('hours', { n: Math.round(min / 60) });
  return t('days', { n: Math.round(min / 1440) });
}

export { useToast, type ToastAction } from './toast';

/** Placa cuadrada con iniciales (o el ícono de grupo). */
export function ChatPlate({ name, kind }: { name: string; kind: 'dm' | 'group' }) {
  const initials =
    name
      .replace(/^\+/, '')
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || '#';
  return (
    <span className={`gr-plate${kind === 'group' ? ' gr-plate-group' : ''}`} aria-hidden="true">
      {kind === 'group' ? (
        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
          <circle cx="9" cy="8" r="3" />
          <circle cx="17" cy="9" r="2.5" />
          <path d="M3 19c.8-3 3.2-4.5 6-4.5s5.2 1.5 6 4.5M15 15c2.6 0 4.6 1.2 5.5 3.5" />
        </svg>
      ) : (
        initials
      )}
    </span>
  );
}

export function LabelTag({ name, color }: { name: string; color: string }) {
  return (
    <span className={`gr-label gr-label-${color}`}>
      <i aria-hidden="true" />
      {name}
    </span>
  );
}

/**
 * Cambio de chat en curso: desde el clic (o J/K) hasta que el chat nuevo se
 * monta, el composer del chat que se deja no acepta texto ni envíos. Así un
 * mensaje nunca sale al chat anterior.
 */
let switchingTo: string | null = null;
let switchTimer: ReturnType<typeof setTimeout> | null = null;
const SWITCH_EVENT = 'gr-chat-switch';

export function markChatSwitch(chatId: string | null): void {
  if (typeof window === 'undefined') return;
  switchingTo = chatId;
  if (switchTimer) clearTimeout(switchTimer);
  // Si la navegación no llega (error, cancelada), el composer vuelve a andar.
  if (chatId) switchTimer = setTimeout(() => markChatSwitch(null), 10_000);
  window.dispatchEvent(new Event(SWITCH_EVENT));
}

/** El chat `chatId` se está dejando por otro. */
export function isLeavingChat(chatId: string): boolean {
  return switchingTo !== null && switchingTo !== chatId;
}

/** El chat al que se está yendo (desde el clic hasta que se monta), o null. La lista lo usa para marcar al instante el borrador del que se deja. */
export function useSwitchingTo(): string | null {
  const [to, setTo] = useState<string | null>(switchingTo);
  useEffect(() => {
    const sync = () => setTo(switchingTo);
    sync();
    window.addEventListener(SWITCH_EVENT, sync);
    return () => window.removeEventListener(SWITCH_EVENT, sync);
  }, []);
  return to;
}

export function useLeavingChat(chatId: string): boolean {
  const [leaving, setLeaving] = useState(false);
  useEffect(() => {
    // Este chat ya se montó: si era el destino, el cambio terminó.
    if (switchingTo === chatId) markChatSwitch(null);
    const sync = () => setLeaving(isLeavingChat(chatId));
    sync();
    window.addEventListener(SWITCH_EVENT, sync);
    return () => window.removeEventListener(SWITCH_EVENT, sync);
  }, [chatId]);
  return leaving;
}

/**
 * Menciones de WhatsApp de un chat de Lines ("@<dígitos>" → "@Nombre"): los
 * miembros por teléfono, los que solo se ven por su lid y, por mensaje, lo que
 * resolvió el servidor (también lids). Solo el teléfono: "@+teléfono"; nada:
 * "@alguien", nunca los dígitos.
 * `labelsFor` es para RichText; `textOf`, para texto plano (citas, fijados, copiar).
 */
/** Sin participantes por lid (una referencia fija: la lista no cambia en cada render). */
const NO_LID_MEMBERS: ReadonlyArray<{ lid: string; name: string }> = [];

/**
 * Los participantes por lid de un grupo (Lines e Inbox) con nombre para todos: quien no tiene ninguno conocido pasa a
 * "Miembro 1", "Miembro 2"... (labelUnnamedLids), así se elige en la lista del "@" y su mención se lee igual en la
 * burbuja. `others`: los nombres de los miembros por teléfono (una etiqueta nunca repite uno).
 */
export function useNamedLidMembers<T extends { lid: string; name: string }>(list: ReadonlyArray<T> | undefined, others?: ReadonlyArray<{ name: string }>): T[] {
  const tw = useTranslations('inboxWa');
  return useMemo(
    () =>
      labelUnnamedLids(
        list ?? (NO_LID_MEMBERS as ReadonlyArray<T>),
        (n) => tw('mentionUnnamed', { n }),
        (others ?? []).map((m) => m.name),
      ),
    [list, others, tw],
  );
}

export function useLinesMentions(members: ReadonlyArray<{ phone: string; name: string }>, lidMembers: ReadonlyArray<{ lid: string; name: string }> = NO_LID_MEMBERS) {
  const tw = useTranslations('inboxWa');
  const someone = tw('mentionSomeone');
  const base = useMemo<Record<string, string>>(
    () =>
      Object.fromEntries([
        ...lidMembers.filter((m) => m.name && /^\d+$/.test(m.lid)).map((m) => [m.lid, m.name]),
        ...members.filter((m) => m.name && /^\d+$/.test(m.phone)).map((m) => [m.phone, m.name]),
      ]),
    [members, lidMembers],
  );
  const labelsFor = useCallback(
    (m: { body: string; mentionNames?: MentionMap }): Record<string, string> | undefined => {
      if (!m.body || !m.body.includes('@')) return undefined;
      return mentionLabels(base, m.mentionNames, (p) => `+${p}`, someone);
    },
    [base, someone],
  );
  const textOf = useCallback((m: { body: string; mentionNames?: MentionMap }, text: string = m.body) => replaceMentions(text, labelsFor({ ...m, body: text })), [labelsFor]);
  return { labelsFor, textOf };
}
