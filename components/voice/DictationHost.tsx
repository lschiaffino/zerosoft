'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { usePathname } from '@/i18n/navigation';
import { parseShortcut, DEFAULT_VOICE_SETTINGS, type VoicePrompt, type VoiceSettings } from '@/lib/voice-types';
import { useDictation } from './useDictation';
import { contextFor, copyText, editableTarget, insertIntoField, replaceSelection, selectionIn, type FieldSelection } from './insert';
import { LevelBars, MicIcon, voiceErrorKey } from './voice-icons';
import { whenIdle } from '@/lib/idle';
import { BAR, MARGIN, pickBarPosition, type BarPos } from './bar-position';

/** Mantener el atajo al menos esto empieza a dictar; un toque más corto deja pasar la tecla. */
const HOLD_MS = 300;
/** Dos toques dentro de este tiempo = manos libres. */
const DOUBLE_TAP_MS = 400;

/** Pegar el último dictado: Ctrl+Cmd+V en Mac (como Wispr Flow), Ctrl+Alt+Shift+V en el resto. */
function isPasteLast(e: KeyboardEvent): boolean {
  if (e.code !== 'KeyV') return false;
  const mac = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
  return mac ? e.metaKey && e.ctrlKey && !e.altKey && !e.shiftKey : e.ctrlKey && e.altKey && e.shiftKey && !e.metaKey;
}

/**
 * Dictado en toda la app (como Wispr Flow): mantener el atajo (Alt+Space por
 * defecto) 300 ms o más graba; al soltar, transcribe, limpia y escribe en el
 * campo que tenía el foco. Un toque corto deja pasar el carácter original
 * (Option+Space escribe su espacio duro); dos toques seguidos entran en manos
 * libres hasta el próximo toque. Sin campo enfocado, el texto se copia. Esc
 * cancela. Ctrl+Cmd+V (Mac) o Ctrl+Alt+Shift+V pega el último dictado. Con un
 * campo enfocado aparece un botón chico de dictar (se apaga en Voice › Ajustes).
 */
interface PendingTap {
  char: string;
  target: HTMLElement | null;
  /** Inputs y textareas: dónde estaba el cursor al tocar. */
  pos?: number;
  /** Contenteditable: el rango del cursor al tocar. */
  range?: Range;
}

function captureTap(char: string, target: HTMLElement | null): PendingTap {
  if (target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement) return { char, target, pos: target.selectionStart ?? target.value.length };
  const sel = window.getSelection();
  return { char, target, range: sel && sel.rangeCount ? sel.getRangeAt(0).cloneRange() : undefined };
}

/** Escribe el carácter del toque corto en su posición original, sin mover el cursor de quien sigue escribiendo. */
function insertTapChar(tap: PendingTap) {
  const el = tap.target;
  if (!tap.char || !el?.isConnected) return;
  if ((el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement) && tap.pos !== undefined) {
    const pos = Math.min(tap.pos, el.value.length);
    const caret = el.selectionStart ?? el.value.length;
    const proto = el instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
    Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(el, el.value.slice(0, pos) + tap.char + el.value.slice(pos));
    const next = caret >= pos ? caret + 1 : caret;
    if (document.activeElement === el) el.setSelectionRange(next, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  if (tap.range) {
    try {
      tap.range.insertNode(document.createTextNode(tap.char));
      el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText', data: tap.char }));
    } catch {
      /* el nodo ya no existe */
    }
  }
}

/** Cabecera y pie de los diálogos (ui-modal, ui-drawer, la ventana rápida): el botón no se apoya sobre su borde. */
const DIALOG_EDGES = '.ui-modal-head, .ui-modal-foot, .ui-drawer-head, .ui-drawer-foot, .qm-head, .qm-foot, header, footer';
const INTERACTIVE = 'button, a[href], input, textarea, select, [role="button"], [role="tab"], [contenteditable="true"], [contenteditable=""]';

/**
 * Dónde va el botón de dictar: un ícono chico pegado a una esquina del campo,
 * por fuera (arriba a la derecha, abajo a la derecha, arriba a la izquierda o
 * abajo a la izquierda). Se descarta la esquina que pisa otro control (enviar,
 * guardar, adjuntar…) o queda fuera de la pantalla; si todas chocan, no se
 * muestra (el atajo sigue andando).
 */
/** ¿Hay texto de este elemento en ese punto? El botón no se apoya sobre un título ni una migaja. */
function hasTextAt(el: Element, x: number, y: number): boolean {
  for (const node of el.childNodes) {
    if (node.nodeType !== Node.TEXT_NODE || !node.nodeValue?.trim()) continue;
    const range = document.createRange();
    range.selectNodeContents(node);
    for (const r of range.getClientRects()) {
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) return true;
    }
  }
  return false;
}

function useBarPosition(field: HTMLElement | null, barRef: RefObject<HTMLButtonElement | null>): BarPos | null {
  const [pos, setPos] = useState<BarPos | null>(null);
  useEffect(() => {
    if (!field) {
      setPos(null);
      return;
    }
    // Campos que piden el botón adentro (data-vc-inset: el campo de un chat). Afuera flotaría sobre la conversación y
    // taparía la hora del último mensaje, según dónde quedara cada mensaje al enfocar; adentro va siempre en la
    // esquina de abajo a la derecha, y el campo deja ese lugar libre mientras se ve (data-vc-bar, styles/voice-host.css).
    const inset = field.hasAttribute('data-vc-inset');
    if (inset) field.setAttribute('data-vc-bar', 'on');
    const place = () => {
      const r = field.getBoundingClientRect();
      // Dentro de un diálogo el botón queda dentro del diálogo (afuera flota sobre la página atenuada) y sin tocar su
      // cabecera ni su pie: a 390 el último campo queda pegado a la fila de botones y el botón caía sobre ese borde.
      const dialog = inset ? null : field.closest('dialog, [role="dialog"], [aria-modal="true"]');
      const modal = dialog?.getBoundingClientRect() ?? null;
      const blocked = dialog
        ? [...dialog.querySelectorAll(DIALOG_EDGES)].filter((el) => !el.contains(field)).map((el) => el.getBoundingClientRect())
        : [];
      // Con un margen alrededor: tampoco se apoya sobre el borde de otro campo o botón.
      const free = (c: { top: number; left: number }) => {
        const m = MARGIN;
        const points = [
          [c.left - m, c.top - m],
          [c.left + BAR + m, c.top - m],
          [c.left - m, c.top + BAR + m],
          [c.left + BAR + m, c.top + BAR + m],
          [c.left + BAR / 2, c.top - m],
          [c.left + BAR / 2, c.top + BAR + m],
          [c.left - m, c.top + BAR / 2],
          [c.left + BAR + m, c.top + BAR / 2],
          [c.left + BAR / 2, c.top + BAR / 2],
        ];
        for (const [x, y] of points) {
          for (const el of document.elementsFromPoint(x, y)) {
            if (el === barRef.current || barRef.current?.contains(el)) continue;
            if (el === field || field.contains(el)) return false;
            if (el.closest(INTERACTIVE)) return false;
            if (hasTextAt(el, x, y)) return false;
          }
        }
        return true;
      };
      const next = pickBarPosition({ field: r, vw: window.innerWidth, vh: window.innerHeight, inset, modal, blocked, free });
      setPos((prev) => (prev && next && prev.top === next.top && prev.left === next.left && prev.inset === next.inset ? prev : next));
    };
    place();
    const ro = new ResizeObserver(place);
    ro.observe(field);
    window.addEventListener('scroll', place, true);
    window.addEventListener('resize', place);
    // Lo que cambia la página sin cambiar el tamaño del campo también cuenta: un comentario nuevo arriba corre el
    // campo hacia abajo (el botón quedaba flotando sobre el comentario) y un menú que se abre junto al campo (las
    // @menciones) ocupa la esquina donde estaba el botón. Una medición por cuadro como mucho.
    let frame = 0;
    const mo = new MutationObserver(() => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      ro.disconnect();
      mo.disconnect();
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener('scroll', place, true);
      window.removeEventListener('resize', place);
      if (inset) field.removeAttribute('data-vc-bar');
    };
  }, [field, barRef]);
  return pos;
}

/**
 * Transforms (Wispr Flow): con texto seleccionado en un campo, un menú de
 * reescrituras guardadas (las de fábrica, las propias y las del equipo).
 */
function TransformsMenu({
  target,
  selection,
  pos,
  onDone,
  onClose,
}: {
  target: HTMLElement;
  selection: FieldSelection;
  pos: { top: number; left: number };
  onDone: (msg: string) => void;
  onClose: () => void;
}) {
  const t = useTranslations('voice.host');
  const tErr = useTranslations('voice.errors');
  const locale = useLocale();
  const tPrompts = useTranslations('voice.prompts');
  const builtin = Object.entries(tPrompts.raw('transforms') as Record<string, { name: string }>).map(([k, v]) => ({ id: `builtin:${k}`, name: v.name }));
  const [own, setOwn] = useState<Array<{ id: string; name: string }>>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  useEffect(() => {
    let alive = true;
    void fetch('/api/voice/prompts?kind=transform')
      .then((r) => (r.ok ? (r.json() as Promise<{ prompts: VoicePrompt[] }>) : { prompts: [] }))
      .then((d) => alive && setOwn(d.prompts.map((p) => ({ id: p.id, name: p.name }))))
      .catch(() => undefined);
    menuRef.current?.querySelector<HTMLButtonElement>('button')?.focus();
    // Clic afuera cierra.
    const onDown = (e: PointerEvent) => {
      if (!menuRef.current?.contains(e.target as Node)) closeRef.current();
    };
    document.addEventListener('pointerdown', onDown, true);
    return () => {
      alive = false;
      document.removeEventListener('pointerdown', onDown, true);
    };
  }, []);
  async function run(item: { id: string; name: string }) {
    setBusy(item.id);
    const res = await fetch('/api/voice/command', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ text: selection.text, transformId: item.id, locale }),
    }).catch(() => null);
    const data = (await res?.json().catch(() => null)) as { text?: string; error?: string } | null;
    setBusy(null);
    if (!res?.ok || !data?.text) {
      onDone(tErr(voiceErrorKey(data?.error ?? (res ? 'generic' : 'network'))));
      onClose();
      return;
    }
    replaceSelection(target, selection, data.text);
    onDone(t('transformDone', { name: item.name }));
    onClose();
  }
  const items = [...own, ...builtin];
  return (
    <div
      ref={menuRef}
      className="vc-transforms"
      role="menu"
      aria-label={t('transformsLabel')}
      style={{ top: pos.top + 28, left: Math.max(8, Math.min(pos.left - 180, window.innerWidth - 228)) }}
      onKeyDown={(e) => {
        const buttons = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>('button') ?? [])];
        const i = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
          target.focus();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          buttons[(i + 1) % buttons.length]?.focus();
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          buttons[(i - 1 + buttons.length) % buttons.length]?.focus();
        }
      }}
    >
      <p className="vc-transforms-title">{t('transformsTitle')}</p>
      {items.map((it) => (
        <button key={it.id} type="button" role="menuitem" className="vc-transforms-item" disabled={busy !== null} aria-busy={busy === it.id || undefined} onClick={() => void run(it)}>
          {busy === it.id ? t('commandWorking') : it.name}
        </button>
      ))}
    </div>
  );
}

export default function DictationHost() {
  const t = useTranslations('voice.host');
  const tErr = useTranslations('voice.errors');
  const locale = useLocale();
  const pathname = usePathname();
  const d = useDictation();
  /** Command Mode: la selección que se va a reescribir con lo que se diga. */
  const commandRef = useRef<FieldSelection | null>(null);
  const [commanding, setCommanding] = useState(false);
  const [selection, setSelection] = useState<FieldSelection | null>(null);
  const [transformsOpen, setTransformsOpen] = useState<{ target: HTMLElement; selection: FieldSelection; pos: { top: number; left: number } } | null>(null);
  const [settings, setSettings] = useState<VoiceSettings | null>(null);
  const [focused, setFocused] = useState<HTMLElement | null>(null);
  const [handsFree, setHandsFree] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const targetRef = useRef<HTMLElement | null>(null);
  const holdingRef = useRef(false);
  const holdTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Primer toque corto pendiente: el carácter que hay que dejar pasar si no llega un segundo toque. */
  const pendingTapRef = useRef<PendingTap | null>(null);
  const startedHoldRef = useRef(false);
  const barRef = useRef<HTMLButtonElement>(null);
  const lastKeyRef = useRef<PendingTap | null>(null);
  const handsFreeRef = useRef(false);
  const lastTextRef = useRef('');
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(null), 3500);
  }, []);

  // Ajustes de la persona (atajo, botón). Sin sesión o sin Voice, valores por defecto.
  useEffect(() => {
    let alive = true;
    const load = () =>
      fetch('/api/voice/settings')
        .then((r) => (r.ok ? r.json() : null))
        .then((data: { settings?: VoiceSettings } | null) => {
          if (alive) setSettings(data?.settings ?? DEFAULT_VOICE_SETTINGS);
        })
        .catch(() => alive && setSettings(DEFAULT_VOICE_SETTINGS));
    // Con el navegador libre: corre en todas las páginas y no compite con los datos de la página.
    const cancel = whenIdle(() => void load());
    const onChange = () => void load();
    window.addEventListener('zs:voice-settings', onChange);
    return () => {
      alive = false;
      cancel();
      window.removeEventListener('zs:voice-settings', onChange);
    };
  }, []);

  const finish = useCallback(async () => {
    holdingRef.current = false;
    handsFreeRef.current = false;
    setHandsFree(false);
    const target = targetRef.current;
    const sel = commandRef.current;
    if (sel && target) {
      commandRef.current = null;
      const out = await d.command({ text: sel.text, locale });
      setCommanding(false);
      if (!out) return;
      if (replaceSelection(target, sel, out.text)) showToast(t('commandDone', { instruction: out.transform ?? out.instruction }));
      return;
    }
    const res = await d.stop({ context: contextFor(target), sourceApp: window.location.pathname });
    if (!res) return;
    lastTextRef.current = res.text;
    window.dispatchEvent(new CustomEvent('zs:voice-dictated', { detail: res }));
    if (target && insertIntoField(target, res.text)) {
      if (res.aiError) showToast(t('insertedRules'));
      return;
    }
    showToast((await copyText(res.text)) ? t('copied') : t('copyFailed'));
  }, [d, showToast, t, locale]);

  const begin = useCallback(
    async (opts: { handsFree: boolean }) => {
      const target = editableTarget(document.activeElement);
      targetRef.current = target;
      // Con Command Mode prendido y texto seleccionado, lo que se diga es una instrucción para reescribirlo.
      const sel = settings?.commandMode ? selectionIn(target) : null;
      commandRef.current = sel;
      setCommanding(!!sel);
      handsFreeRef.current = opts.handsFree;
      setHandsFree(opts.handsFree);
      await d.start();
    },
    [d, settings?.commandMode],
  );

  d.autoStopRef.current = () => void finish();

  useEffect(() => {
    if (d.error) {
      showToast(tErr(voiceErrorKey(d.error)));
      d.setError(null);
    }
  }, [d, d.error, showToast, tErr]);

  useEffect(() => {
    const sc = parseShortcut(settings?.shortcut ?? DEFAULT_VOICE_SETTINGS.shortcut);
    const matches = (e: KeyboardEvent) =>
      e.code === sc.code && e.altKey === sc.alt && e.ctrlKey === sc.ctrl && e.shiftKey === sc.shift && e.metaKey === sc.meta;

    const clearHold = () => {
      if (holdTimerRef.current) clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    };

    const onDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && (d.state === 'recording' || d.state === 'starting')) {
        e.preventDefault();
        e.stopPropagation();
        holdingRef.current = false;
        handsFreeRef.current = false;
        commandRef.current = null;
        setCommanding(false);
        clearHold();
        setHandsFree(false);
        d.cancel();
        showToast(t('cancelled'));
        return;
      }
      if (isPasteLast(e)) {
        const target = editableTarget(document.activeElement);
        if (!target) return;
        e.preventDefault();
        // El último dictado sale del historial del servidor (también los de la app de escritorio).
        void fetch('/api/voice/sessions?kind=dictation&limit=1')
          .then((r) => (r.ok ? (r.json() as Promise<{ sessions: Array<{ text: string }> }>) : null))
          .then((data) => {
            const text = data?.sessions[0]?.text || lastTextRef.current;
            if (text) insertIntoField(target, text);
          })
          .catch(() => lastTextRef.current && insertIntoField(target, lastTextRef.current));
        return;
      }
      if (!matches(e)) return;
      // Se retiene la tecla: si resulta ser un toque corto, el carácter se escribe después.
      e.preventDefault();
      e.stopPropagation();
      if (e.repeat) return;
      if (handsFreeRef.current && d.state === 'recording') {
        void finish();
        return;
      }
      if (d.state !== 'idle') return;
      holdingRef.current = true;
      startedHoldRef.current = false;
      const char = e.key.length === 1 && !e.ctrlKey && !e.metaKey ? e.key : '';
      const target = editableTarget(document.activeElement);
      const tapInfo = captureTap(char, target);
      clearHold();
      holdTimerRef.current = setTimeout(() => {
        holdTimerRef.current = null;
        if (!holdingRef.current) return;
        startedHoldRef.current = true;
        pendingTapRef.current = null;
        if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
        void begin({ handsFree: false });
      }, HOLD_MS);
      // Para el keyup: el carácter de este toque.
      lastKeyRef.current = tapInfo;
    };

    const onUp = (e: KeyboardEvent) => {
      if (!holdingRef.current) return;
      const releasedMain = e.code === sc.code;
      const releasedMod = (sc.alt && e.key === 'Alt') || (sc.ctrl && e.key === 'Control') || (sc.meta && e.key === 'Meta') || (sc.shift && e.key === 'Shift');
      if (!releasedMain && !releasedMod) return;
      holdingRef.current = false;
      if (startedHoldRef.current) {
        e.preventDefault();
        startedHoldRef.current = false;
        void finish();
        return;
      }
      // Toque corto.
      clearHold();
      const tap = lastKeyRef.current ?? { char: '', target: null };
      if (pendingTapRef.current) {
        // Segundo toque: manos libres (el primero no escribe nada).
        pendingTapRef.current = null;
        if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
        void begin({ handsFree: true });
        return;
      }
      pendingTapRef.current = tap;
      if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      tapTimerRef.current = setTimeout(() => {
        const pending = pendingTapRef.current;
        pendingTapRef.current = null;
        // No hubo segundo toque: se escribe el carácter original (p. ej. el espacio duro de
        // Option+Space) donde estaba el cursor al tocar, aunque se haya seguido escribiendo.
        if (pending) insertTapChar(pending);
      }, DOUBLE_TAP_MS);
    };

    const onFocus = () => setFocused(editableTarget(document.activeElement));
    // Selección en el campo enfocado: muestra el botón de transforms.
    const onSelection = () => {
      const el = editableTarget(document.activeElement);
      setSelection(el ? selectionIn(el) : null);
    };
    document.addEventListener('selectionchange', onSelection);
    // En inputs y textareas algunos navegadores solo avisan con "select" o al soltar la tecla o el mouse.
    document.addEventListener('select', onSelection, true);
    document.addEventListener('keyup', onSelection, true);
    document.addEventListener('mouseup', onSelection, true);
    const onToggle = () => {
      if (d.state === 'recording') void finish();
      else if (d.state === 'idle') void begin({ handsFree: true });
    };

    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    document.addEventListener('focusin', onFocus);
    document.addEventListener('focusout', onFocus);
    window.addEventListener('zs:voice-dictate', onToggle);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
      document.removeEventListener('focusin', onFocus);
      document.removeEventListener('focusout', onFocus);
      document.removeEventListener('selectionchange', onSelection);
      document.removeEventListener('select', onSelection, true);
      document.removeEventListener('keyup', onSelection, true);
      document.removeEventListener('mouseup', onSelection, true);
      window.removeEventListener('zs:voice-dictate', onToggle);
    };
  }, [settings, d, begin, finish, showToast, t]);

  const shortcut = settings?.shortcut ?? DEFAULT_VOICE_SETTINGS.shortcut;
  const busy = d.state !== 'idle';
  const onDictationPage = pathname.startsWith('/app/voice/dictation');
  // data-dictation-bar="off": editores de bloques (Docs) donde el botón flotante tapa el texto; el atajo sigue andando.
  const barWanted = !busy && !onDictationPage && !!focused && !focused.closest('[data-dictation-bar="off"]') && (settings?.showBar ?? false);
  const barPos = useBarPosition(barWanted ? focused : null, barRef);
  const showBar = barWanted && !!barPos;

  return (
    <>
      {busy && (
        <div className="vc-host" role="status" aria-live="polite">
          <MicIcon />
          {d.state === 'recording' ? <LevelBars level={d.level} /> : <span className="vc-spinner" aria-hidden="true" />}
          <span className="vc-host-label">
            {commanding && d.state === 'transcribing'
              ? t('commandWorking')
              : commanding && d.state === 'recording'
                ? t('commandListening')
                : d.state === 'transcribing'
              ? t('transcribing')
              : d.state === 'starting'
                ? t('starting')
                : handsFree
                  ? t('listeningHandsFree', { shortcut })
                  : t('listeningHold')}
          </span>
          {d.state === 'recording' && (
            <>
              <button type="button" className="btn btn-sm btn-primary" onMouseDown={(e) => e.preventDefault()} onClick={() => void finish()}>
                {t('done')}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  handsFreeRef.current = false;
                  commandRef.current = null;
                  setCommanding(false);
                  setHandsFree(false);
                  d.cancel();
                }}
              >
                {t('cancel')}
              </button>
            </>
          )}
        </div>
      )}
      {showBar && (
        <button
          ref={barRef}
          type="button"
          className={`vc-bar${barPos?.inset ? ' is-inset' : ''}`}
          data-testid="dictation-bar"
          style={{ top: barPos!.top, left: barPos!.left }}
          aria-label={t('barLabel', { shortcut })}
          title={t('barLabel', { shortcut })}
          // Que el campo no pierda el foco: ahí va el texto.
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => void begin({ handsFree: true })}
        >
          <MicIcon size={14} />
        </button>
      )}
      {showBar && selection && focused && !transformsOpen && (
        <button
          type="button"
          className={`vc-bar vc-bar-transform${barPos?.inset ? ' is-inset' : ''}`}
          style={{ top: barPos!.top, left: barPos!.left - BAR - 4 }}
          aria-label={t('transformsLabel')}
          title={t('transformsLabel')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => setTransformsOpen({ target: focused, selection, pos: barPos! })}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="M4 20h4L19 9l-4-4L4 16v4zM14 6l4 4" />
          </svg>
        </button>
      )}
      {transformsOpen && (
        <TransformsMenu
          target={transformsOpen.target}
          selection={transformsOpen.selection}
          pos={transformsOpen.pos}
          onDone={showToast}
          onClose={() => setTransformsOpen(null)}
        />
      )}
      {toast && (
        <div className="vc-toast" role="status">
          {toast}
        </div>
      )}
    </>
  );
}
