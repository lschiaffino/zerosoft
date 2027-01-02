'use client';

import { useEffect, useRef } from 'react';

/**
 * Los atajos de WhatsApp Web (Ctrl+Alt+…), en Lines y en Inbox, para que quien
 * viene de WhatsApp use los mismos dedos. Andan también con el foco en el campo
 * del mensaje, como en WhatsApp. En Mac sirven Ctrl+Option y Cmd+Ctrl.
 *
 * Se reconoce la tecla física (`code`), no el carácter: con Alt el carácter
 * cambia según el teclado. AltGr (que el navegador manda como Ctrl+Alt en
 * Windows) no cuenta: escribe @, € o ñ en muchos teclados.
 */

export type WaShortcut =
  | 'unread'
  | 'mute'
  | 'archive'
  | 'pin'
  | 'search'
  | 'searchChat'
  | 'newChat'
  | 'newGroup'
  | 'nextChat'
  | 'prevChat'
  | 'emoji'
  | 'gifs'
  | 'stickers'
  | 'profile'
  | 'settings'
  | 'deleteChat'
  | 'lockApp';

type KeyLike = Pick<KeyboardEvent, 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey' | 'code'> & {
  getModifierState?: (key: string) => boolean;
};

const WITH_SHIFT: Record<string, WaShortcut> = {
  KeyU: 'unread',
  KeyM: 'mute',
  KeyE: 'archive',
  KeyP: 'pin',
  KeyF: 'searchChat',
  // Grupo nuevo, como en WhatsApp Web (Ctrl+Alt+N sin Shift es el chat nuevo).
  KeyN: 'newGroup',
  Tab: 'prevChat',
};

const NO_SHIFT: Record<string, WaShortcut> = {
  Slash: 'search',
  KeyN: 'newChat',
  Tab: 'nextChat',
  // El panel de expresiones del campo del mensaje, en su pestaña (components/groups/wa/EmojiPicker.tsx).
  KeyE: 'emoji',
  KeyG: 'gifs',
  KeyS: 'stickers',
  // Perfil y Ajustes, como WhatsApp Web (Ctrl+Alt+P sin Shift; con Shift es fijar).
  KeyP: 'profile',
  Comma: 'settings',
  // Borrar el chat abierto, con su confirmación (Ctrl+Alt+Backspace en WhatsApp Web).
  Backspace: 'deleteChat',
  // Bloquear la app, como WhatsApp Web (Ctrl+Alt+L), con el bloqueo de pantalla prendido (components/chat-lock/ScreenLock.tsx).
  KeyL: 'lockApp',
};

/** Qué atajo de WhatsApp Web es esta tecla, o null. */
export function waShortcutOf(e: KeyLike): WaShortcut | null {
  if (e.getModifierState?.('AltGraph')) return null;
  const ctrlAlt = e.ctrlKey && e.altKey && !e.metaKey;
  const cmdCtrl = e.metaKey && e.ctrlKey && !e.altKey;
  if (!ctrlAlt && !cmdCtrl) return null;
  return (e.shiftKey ? WITH_SHIFT : NO_SHIFT)[e.code] ?? null;
}

/**
 * Escucha los atajos de WhatsApp Web y llama al que corresponda. Cada pantalla
 * pasa solo los que maneja (la lista los de la lista, el chat los del chat).
 * Con un diálogo modal abierto no hace nada.
 */
export function useWaShortcuts(handlers: Partial<Record<WaShortcut, () => void>>, enabled = true): void {
  const ref = useRef(handlers);
  ref.current = handlers;
  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat) return;
      const which = waShortcutOf(e);
      const run = which ? ref.current[which] : undefined;
      if (!run) return;
      if (modalOpen()) return;
      e.preventDefault();
      run();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

function modalOpen(): boolean {
  if (document.querySelector('[role="dialog"][aria-modal="true"]')) return true;
  try {
    return !!document.querySelector('dialog:modal');
  } catch {
    return false;
  }
}

/**
 * Velocidad de la nota de voz que suena, como WhatsApp Web: Shift+. la sube y Shift+, la baja (1× → 1.5× → 2×).
 * Con el foco en un campo de texto no cuenta: ahí Shift+. escribe ">" (y una cita al principio del mensaje).
 * Devuelve +1, -1 o 0.
 */
export function voiceSpeedStep(e: KeyLike & { target?: EventTarget | null }): -1 | 0 | 1 {
  if (!e.shiftKey || e.ctrlKey || e.altKey || e.metaKey) return 0;
  const step = e.code === 'Period' ? 1 : e.code === 'Comma' ? -1 : 0;
  if (!step) return 0;
  const el = e.target as (HTMLElement & { isContentEditable?: boolean }) | null | undefined;
  const tag = el?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el?.isContentEditable) return 0;
  return step;
}

/** Las teclas de cada atajo, para la ayuda (en Mac también sirve Cmd+Ctrl). */
export const WA_SHORTCUT_KEYS: ReadonlyArray<{ id: WaShortcut | 'editLast' | 'sendDone' | 'voiceFaster' | 'voiceSlower'; keys: string[] }> = [
  { id: 'nextChat', keys: ['Ctrl', 'Alt', 'Tab'] },
  { id: 'prevChat', keys: ['Ctrl', 'Alt', '⇧', 'Tab'] },
  { id: 'search', keys: ['Ctrl', 'Alt', '/'] },
  { id: 'searchChat', keys: ['Ctrl', 'Alt', '⇧', 'F'] },
  { id: 'newChat', keys: ['Ctrl', 'Alt', 'N'] },
  { id: 'newGroup', keys: ['Ctrl', 'Alt', '⇧', 'N'] },
  { id: 'unread', keys: ['Ctrl', 'Alt', '⇧', 'U'] },
  { id: 'pin', keys: ['Ctrl', 'Alt', '⇧', 'P'] },
  { id: 'archive', keys: ['Ctrl', 'Alt', '⇧', 'E'] },
  { id: 'mute', keys: ['Ctrl', 'Alt', '⇧', 'M'] },
  { id: 'deleteChat', keys: ['Ctrl', 'Alt', '⌫'] },
  { id: 'profile', keys: ['Ctrl', 'Alt', 'P'] },
  { id: 'settings', keys: ['Ctrl', 'Alt', ','] },
  { id: 'emoji', keys: ['Ctrl', 'Alt', 'E'] },
  { id: 'gifs', keys: ['Ctrl', 'Alt', 'G'] },
  { id: 'stickers', keys: ['Ctrl', 'Alt', 'S'] },
  { id: 'lockApp', keys: ['Ctrl', 'Alt', 'L'] },
  // Sin Ctrl+Alt: con el campo del mensaje vacío (lib/wa-edit-last.ts).
  { id: 'editLast', keys: ['↑'] },
  // Sin Ctrl+Alt y fuera del campo del mensaje: la nota de voz que suena (voiceSpeedStep).
  { id: 'voiceFaster', keys: ['⇧', '.'] },
  { id: 'voiceSlower', keys: ['⇧', ','] },
  // Con el foco en el campo: manda y cierra el chat (en Inbox, lo marca hecho). No es de WhatsApp Web: como el
  // "Enviar y archivar" de Front y el ⌘⌥Enter del correo de Inbox.
  { id: 'sendDone', keys: ['Ctrl', 'Alt', 'Enter'] },
];
