'use client';

import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type ReactNode, type TextareaHTMLAttributes } from 'react';
import ComposeFormatBar from './ComposeFormatBar';
import { formatForKey, formatSelection, type WaFormat } from '@/lib/wa-compose-format';
import { pasteAsWa } from '@/lib/wa-paste-format';

/** Un tramo del texto a pintar como mención: [start, end). */
export interface HighlightRange {
  start: number;
  end: number;
}

/** Lo que se copia del campo a la capa de arriba para que cada letra caiga en el mismo lugar. */
const MIRRORED = [
  'fontFamily',
  'fontSize',
  'fontWeight',
  'fontStyle',
  'fontVariant',
  'fontFeatureSettings',
  'fontKerning',
  'letterSpacing',
  'wordSpacing',
  'lineHeight',
  'textIndent',
  'textTransform',
  'tabSize',
  'paddingTop',
  'paddingRight',
  'paddingBottom',
  'paddingLeft',
  'direction',
] as const;

type Props = Omit<TextareaHTMLAttributes<HTMLTextAreaElement>, 'value'> & {
  value: string;
  /** Menciones del texto, en orden y sin superponerse. Sin ninguna, el campo es un textarea común. */
  highlights: ReadonlyArray<HighlightRange>;
  /** Algo que flota sobre el borde del campo sin ocupar lugar (p. ej. el "Pulir" de la AI). */
  adornment?: ReactNode;
};

/** Dónde cae la letra `index` del campo, en px desde su borde izquierdo (para poner la barra de formato encima). */
function caretLeft(el: HTMLTextAreaElement, index: number): number {
  const cs = window.getComputedStyle(el);
  const probe = document.createElement('div');
  for (const p of MIRRORED) probe.style[p] = cs[p];
  probe.style.position = 'absolute';
  probe.style.visibility = 'hidden';
  probe.style.whiteSpace = 'pre-wrap';
  probe.style.overflowWrap = 'break-word';
  probe.style.width = `${el.clientWidth}px`;
  probe.textContent = el.value.slice(0, index);
  const mark = document.createElement('span');
  mark.textContent = '​';
  probe.appendChild(mark);
  document.body.appendChild(probe);
  const left = mark.offsetLeft;
  probe.remove();
  return el.offsetLeft + el.clientLeft + left - el.scrollLeft;
}

/**
 * Reemplaza un tramo del campo como si se hubiera escrito: el cambio pasa por el onChange de siempre y Ctrl/⌘+Z lo
 * deshace. Si el navegador no puede insertar texto así, el valor se pone a mano y se avisa con un evento input.
 */
function replaceRange(el: HTMLTextAreaElement, from: number, to: number, insert: string) {
  el.focus();
  el.setSelectionRange(from, to);
  if (document.execCommand?.('insertText', false, insert)) return;
  const next = el.value.slice(0, from) + insert + el.value.slice(to);
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')?.set?.call(el, next);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}

/**
 * Campo de texto con las @menciones en color, como el de WhatsApp Web. Un
 * textarea no puede pintar partes del texto: encima va una capa con el mismo
 * texto (misma letra, mismo relleno, mismo ancho de renglón y el mismo
 * scroll) que pinta todo, y el texto del textarea queda transparente (el
 * cursor y la selección siguen siendo los del textarea). La capa no recibe
 * clics. Solo aparece cuando hay alguna mención.
 */
const MentionTextarea = forwardRef<HTMLTextAreaElement, Props>(function MentionTextarea({ value, highlights, adornment, className, onScroll, onKeyDown, onSelect, onBlur, onPaste, ...rest }, ref) {
  const area = useRef<HTMLTextAreaElement>(null);
  // Ctrl/⌘+Shift+V (pegar sin formato): el próximo pegado entra tal cual, sin pasar a formato de WhatsApp.
  const plainPaste = useRef(0);
  const mirror = useRef<HTMLDivElement>(null);
  useImperativeHandle(ref, () => area.current as HTMLTextAreaElement);
  const on = highlights.length > 0;

  // Formato como en WhatsApp Web: con texto elegido aparece la barra arriba del campo; los atajos andan siempre.
  // `left`: dónde empieza lo elegido (la barra se alinea ahí). Esc la cierra hasta la próxima selección.
  const [bar, setBar] = useState<{ start: number; end: number; left: number } | null>(null);
  const editable = !rest.disabled && !rest.readOnly;
  const readSelection = useCallback((el: HTMLTextAreaElement) => {
    const { selectionStart: s, selectionEnd: e } = el;
    if (el.disabled || el.readOnly || s === e || document.activeElement !== el) return setBar(null);
    setBar((b) => (b && b.start === s && b.end === e ? b : { start: s, end: e, left: caretLeft(el, s) }));
  }, []);
  // Toda forma de elegir texto: mouse, teclado, "seleccionar todo" del menú, doble toque. El onSelect de React no se
  // entera de todas (Chrome avisa el cambio de selección de un campo en el campo mismo, no en el documento).
  useEffect(() => {
    const el = area.current;
    if (!el) return;
    const read = () => readSelection(el);
    el.addEventListener('select', read);
    el.addEventListener('selectionchange', read);
    document.addEventListener('selectionchange', read);
    return () => {
      el.removeEventListener('select', read);
      el.removeEventListener('selectionchange', read);
      document.removeEventListener('selectionchange', read);
    };
  }, [readSelection]);
  const applyFormat = (kind: WaFormat) => {
    const el = area.current;
    if (!el || !editable) return false;
    const edit = formatSelection(el.value, el.selectionStart, el.selectionEnd, kind);
    if (!edit) return false;
    replaceRange(el, edit.from, edit.to, edit.insert);
    el.setSelectionRange(edit.selStart, edit.selEnd);
    readSelection(el);
    return true;
  };

  // La capa copia la letra y el relleno del campo, y su caja interna (sin el borde ni la barra de scroll).
  const sync = useCallback(() => {
    const el = area.current;
    const m = mirror.current;
    if (!el || !m) return;
    const cs = window.getComputedStyle(el);
    for (const p of MIRRORED) m.style[p] = cs[p];
    m.style.top = `${el.offsetTop + el.clientTop}px`;
    m.style.left = `${el.offsetLeft + el.clientLeft}px`;
    m.style.width = `${el.clientWidth}px`;
    m.style.height = `${el.clientHeight}px`;
    m.scrollTop = el.scrollTop;
    m.scrollLeft = el.scrollLeft;
  }, []);

  useLayoutEffect(() => {
    if (!on) return;
    sync();
  });

  // El campo cambia de tamaño (crece con el texto, se angosta la ventana, cambia la letra): la capa lo sigue.
  useLayoutEffect(() => {
    const el = area.current;
    if (!on || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => sync());
    ro.observe(el);
    return () => ro.disconnect();
  }, [on, sync]);

  const parts: ReactNode[] = [];
  if (on) {
    let pos = 0;
    highlights.forEach((h, i) => {
      if (h.start < pos || h.end > value.length) return;
      if (h.start > pos) parts.push(value.slice(pos, h.start));
      parts.push(
        <span key={i} className="wa-input-mention">
          {value.slice(h.start, h.end)}
        </span>,
      );
      pos = h.end;
    });
    // Un salto de línea al final necesita algo después para ocupar su renglón.
    parts.push(`${value.slice(pos)}​`);
  }

  return (
    <div className={`wa-input-box${on ? ' has-mentions' : ''}`}>
      <textarea
        ref={area}
        value={value}
        className={className}
        // El botón de dictar va dentro del campo, no sobre la conversación (components/voice/DictationHost.tsx).
        data-vc-inset=""
        onScroll={(e) => {
          if (on) sync();
          onScroll?.(e);
        }}
        onSelect={(e) => {
          readSelection(e.currentTarget);
          onSelect?.(e);
        }}
        onBlur={(e) => {
          setBar(null);
          onBlur?.(e);
        }}
        onKeyDown={(e) => {
          if ((e.metaKey || e.ctrlKey) && e.shiftKey && e.key.toLowerCase() === 'v') plainPaste.current = Date.now();
          const kind = formatForKey(e);
          if (kind && editable && !e.nativeEvent.isComposing) {
            // Sin nada elegido, Ctrl/⌘+B no hace nada (y tampoco lo que haría el navegador).
            e.preventDefault();
            applyFormat(kind);
            return;
          }
          if (e.key === 'Escape' && bar) {
            e.preventDefault();
            setBar(null);
            return;
          }
          onKeyDown?.(e);
        }}
        {...rest}
        // Texto con formato (Markdown de una IA, negrita de Docs o de una página) entra con el formato de WhatsApp,
        // de una vez y con un solo Ctrl/⌘+Z. Lo de quien usa el campo (p. ej. pegar archivos) va primero.
        onPaste={(e) => {
          onPaste?.(e);
          const el = e.currentTarget;
          if (e.defaultPrevented || !editable || !e.clipboardData) return;
          const insert = pasteAsWa(
            { text: e.clipboardData.getData('text/plain'), html: e.clipboardData.getData('text/html') },
            typeof DOMParser === 'undefined' ? null : new DOMParser(),
          );
          if (insert === null) return;
          // El aviso de Ctrl/⌘+Shift+V se gasta en el pegado que se habría convertido (no en uno vacío).
          const plain = Date.now() - plainPaste.current < 1000;
          plainPaste.current = 0;
          if (plain) return;
          e.preventDefault();
          replaceRange(el, el.selectionStart, el.selectionEnd, insert);
        }}
      />
      {bar && <ComposeFormatBar left={bar.left} onFormat={(kind) => void applyFormat(kind)} />}
      {on && (
        <div ref={mirror} className="wa-input-mirror" aria-hidden="true" data-testid="mention-mirror">
          {parts}
        </div>
      )}
      {adornment}
    </div>
  );
});

export default MentionTextarea;
