'use client';

import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

/**
 * El teclado del teléfono en el chat (Lines e Inbox), como WhatsApp.
 */

/**
 * En el botón de enviar (y los que van al lado del campo): tocarlo no le saca el foco al campo, así el teclado
 * queda abierto después de mandar. El clic sigue llegando.
 */
export const keepFocus = {
  onPointerDown: (e: ReactPointerEvent<HTMLElement>) => {
    if (e.pointerType !== 'mouse') e.preventDefault();
  },
  onMouseDown: (e: ReactMouseEvent<HTMLElement>) => e.preventDefault(),
};

/**
 * Si Enter manda el mensaje. En la computadora sí (Shift+Enter hace un renglón nuevo). En el teléfono, solo con el
 * dedo y sin mouse ni trackpad, Enter hace un renglón nuevo, como WhatsApp en el celular, y se manda con el botón.
 * ⌘/Ctrl+Enter manda siempre (un teclado conectado a una tablet). Con "Enter manda el mensaje" apagado (Ajustes ›
 * Visualización › Teclado, lib/chat-display.ts enterSends), Enter hace un renglón nuevo también en la computadora.
 */
export function enterSends(e: { metaKey: boolean; ctrlKey: boolean }, pref = true): boolean {
  if (e.metaKey || e.ctrlKey) return true;
  if (!pref) return false;
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return true;
  return !(window.matchMedia('(hover: none) and (pointer: coarse)').matches && !window.matchMedia('(any-pointer: fine)').matches);
}

/**
 * Tocar la conversación (no un link, un botón ni un campo) cierra el teclado. Con el mouse no hace nada: en la
 * computadora el campo sigue con el foco.
 */
export function tapClosesKeyboard(e: ReactMouseEvent<HTMLElement>) {
  if (!window.matchMedia('(hover: none), (pointer: coarse)').matches) return;
  const target = e.target as HTMLElement;
  if (target.closest('a, button, input, textarea, select, video, audio, [role="button"], [contenteditable="true"]')) return;
  const active = document.activeElement as HTMLElement | null;
  if (active && active.matches('textarea, input') && active.closest('.wa-composer')) active.blur();
}
