'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  badgeText,
  CHAT_TONES_KEY,
  chatToneOf,
  CUE_SOUND_KEY,
  cueSoundOn,
  cueToneFor,
  mayPlayCue,
  newMessageChats,
  parseChatTones,
  withChatTone,
  type ChatTone,
  type CueMemory,
  type CueRow,
} from '@/lib/wa-message-cue';

/**
 * Lines e Inbox: el aviso de mensaje nuevo con la pestaña en segundo plano, como en WhatsApp Web (lib/wa-message-cue.ts).
 * La cuenta de no leídos va en el ícono de la pestaña y suena un tono corto cuando llega algo a un chat que no está
 * silenciado. Con el chat abierto y la ventana al frente no suena: ya lo estás viendo.
 *
 * Todo pasa en el navegador: no pide nada al servidor ni escribe en la base.
 */

const ICON_LINKS = 'link[rel~="icon"]';
const SIZE = 64;
/** El punto del ícono: rojo fijo, legible sobre el ícono claro y el oscuro. */
const BADGE_FILL = '#e5484d';

let audio: AudioContext | null = null;
let lastPlayed = 0;

/** Una nota: frecuencia (Hz), cuándo empieza (s), cuánto dura (s), volumen y forma de onda. */
type Note = [freq: number, offset: number, length: number, peak: number, wave: OscillatorType];

/** Cada tono son notas cortas generadas acá (sin archivos de audio). 'default' es el de siempre: dos notas suaves. */
const TONE_NOTES: Record<Exclude<ChatTone, 'none'>, Note[]> = {
  default: [
    [880, 0, 0.22, 0.12, 'sine'],
    [1174.66, 0.1, 0.22, 0.12, 'sine'],
  ],
  chime: [
    [1318.51, 0, 0.2, 0.1, 'sine'],
    [1567.98, 0.09, 0.2, 0.1, 'sine'],
    [2093, 0.18, 0.3, 0.09, 'sine'],
  ],
  pop: [[620, 0, 0.09, 0.16, 'triangle']],
  bell: [
    [1046.5, 0, 0.7, 0.11, 'sine'],
    [2093, 0, 0.45, 0.04, 'sine'],
  ],
  ping: [[1760, 0, 0.16, 0.1, 'sine']],
};

/**
 * Suena el tono (el de siempre si no se dice otro). Una ráfaga suena una vez (lib/wa-message-cue.ts → mayPlayCue);
 * `preview` (al elegir un tono) suena siempre.
 */
export function playMessageCue(now = Date.now(), tone: Exclude<ChatTone, 'none'> = 'default', preview = false): boolean {
  if (!preview && !mayPlayCue(lastPlayed, now)) return false;
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) return false;
  try {
    audio ??= new Ctx();
    // Hasta el primer clic o tecla el navegador lo deja en pausa: se intenta igual, sin romper nada si no deja.
    if (audio.state === 'suspended') void audio.resume().catch(() => undefined);
    const t0 = audio.currentTime;
    for (const [freq, offset, length, peak, wave] of TONE_NOTES[tone] ?? TONE_NOTES.default) {
      const osc = audio.createOscillator();
      const gain = audio.createGain();
      osc.type = wave;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t0 + offset);
      gain.gain.exponentialRampToValueAtTime(peak, t0 + offset + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, t0 + offset + length);
      osc.connect(gain).connect(audio.destination);
      osc.start(t0 + offset);
      osc.stop(t0 + offset + length + 0.02);
    }
    if (!preview) lastPlayed = now;
    return true;
  } catch {
    return false;
  }
}

function readTones(): Record<string, ChatTone> {
  try {
    return parseChatTones(window.localStorage.getItem(CHAT_TONES_KEY));
  } catch {
    return {};
  }
}

/**
 * El tono de un chat en este navegador: [tono, cambiar]. Hasta montar vale el de siempre (igual que el servidor).
 * Se mantiene al día entre pestañas.
 */
export function useChatTone(id: string): [ChatTone, (tone: ChatTone) => void] {
  const [tone, setTone] = useState<ChatTone>('default');
  useEffect(() => {
    setTone(chatToneOf(readTones(), id));
    const sync = (e: StorageEvent) => {
      if (e.key === CHAT_TONES_KEY) setTone(chatToneOf(readTones(), id));
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, [id]);
  const set = useCallback(
    (next: ChatTone) => {
      setTone(next);
      try {
        const saved = withChatTone(readTones(), id, next);
        if (saved) window.localStorage.setItem(CHAT_TONES_KEY, saved);
        else window.localStorage.removeItem(CHAT_TONES_KEY);
      } catch {
        // Sin almacenamiento (modo privado estricto): vale para esta visita.
      }
    },
    [id],
  );
  return [tone, set];
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

let drawing = 0;

/** Pone (o saca, con 0) la cuenta sobre el ícono de la pestaña. Guarda el ícono original en el mismo <link> para volver. */
export async function setFaviconBadge(count: number): Promise<void> {
  const token = ++drawing;
  const links = [...document.head.querySelectorAll<HTMLLinkElement>(ICON_LINKS)];
  if (!links.length) return;
  const text = badgeText(count);
  if (!text) {
    for (const l of links) {
      if (l.dataset.zsHref === undefined) continue;
      l.setAttribute('href', l.dataset.zsHref);
      if (l.dataset.zsType) l.setAttribute('type', l.dataset.zsType);
      else l.removeAttribute('type');
      delete l.dataset.zsHref;
      delete l.dataset.zsType;
      delete l.dataset.zsBadge;
    }
    return;
  }
  // El ícono de base: el vectorial si está (se ve bien a 64 px), si no el primero.
  const original = (l: HTMLLinkElement) => l.dataset.zsHref ?? l.getAttribute('href') ?? '';
  const base = links.find((l) => (l.dataset.zsType ?? l.getAttribute('type') ?? '').includes('svg')) ?? links[0];
  const img = await loadImage(original(base));
  if (token !== drawing) return;
  const canvas = document.createElement('canvas');
  canvas.width = SIZE;
  canvas.height = SIZE;
  const g = canvas.getContext('2d');
  if (!g) return;
  if (img) g.drawImage(img, 0, 0, SIZE, SIZE);
  const wide = text.length > 2;
  const r = wide ? 25 : 21;
  const cx = SIZE - r;
  const cy = r;
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.fillStyle = BADGE_FILL;
  g.fill();
  g.fillStyle = '#fff';
  g.font = `700 ${wide ? 24 : text.length > 1 ? 28 : 32}px system-ui, -apple-system, 'Segoe UI', sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, cx, cy + 2);
  let url = '';
  try {
    url = canvas.toDataURL('image/png');
  } catch {
    return;
  }
  for (const l of links) {
    if (l.dataset.zsHref === undefined) {
      l.dataset.zsHref = l.getAttribute('href') ?? '';
      l.dataset.zsType = l.getAttribute('type') ?? '';
    }
    l.setAttribute('href', url);
    l.setAttribute('type', 'image/png');
    l.dataset.zsBadge = text;
  }
}

function readSound(): boolean {
  try {
    return cueSoundOn(window.localStorage.getItem(CUE_SOUND_KEY));
  } catch {
    return true;
  }
}

/** La preferencia del sonido en este navegador: [prendido, cambiar]. Hasta montar vale "prendido" (igual que el servidor). */
export function useCueSound(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(true);
  useEffect(() => {
    setOn(readSound());
    const sync = (e: StorageEvent) => {
      if (e.key === CUE_SOUND_KEY) setOn(readSound());
    };
    window.addEventListener('storage', sync);
    return () => window.removeEventListener('storage', sync);
  }, []);
  const set = useCallback((next: boolean) => {
    setOn(next);
    try {
      if (next) window.localStorage.removeItem(CUE_SOUND_KEY);
      else window.localStorage.setItem(CUE_SOUND_KEY, 'off');
    } catch {
      // Sin almacenamiento (modo privado estricto): vale para esta visita.
    }
  }, []);
  return [on, set];
}

/**
 * `rows`: la lista tal como está en pantalla. `unread`: la cuenta que va en el ícono. `openId`: el chat abierto.
 */
export function useMessageCue({ rows, unread, openId }: { rows: readonly CueRow[]; unread: number; openId?: string | null }): void {
  const memory = useRef<CueMemory | null>(null);
  const open = useRef(openId);
  open.current = openId;

  useEffect(() => {
    // Sin filas todavía no hay nada que recordar: la primera lectura con chats es la que fija el punto de partida.
    if (!rows.length && !memory.current) return;
    const res = newMessageChats(memory.current, rows);
    memory.current = res.memory;
    const watching = document.visibilityState === 'visible' && document.hasFocus();
    const fresh = res.fresh.filter((id) => !(watching && id === open.current));
    // El tono del primero que llegó (cada chat puede tener el suyo, o ninguno).
    const tone = fresh.length && readSound() ? cueToneFor(fresh, readTones()) : null;
    if (tone) playMessageCue(Date.now(), tone);
  }, [rows]);

  useEffect(() => {
    void setFaviconBadge(unread);
  }, [unread]);
  // Al salir de la app el ícono vuelve a ser el de siempre.
  useEffect(() => () => void setFaviconBadge(0), []);
}
