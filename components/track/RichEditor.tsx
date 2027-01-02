'use client';

import {
  forwardRef,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ClipboardEvent,
  type DragEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { escapeHtml, hexTextColor, TEXT_COLORS, TEXT_FONT_LABELS, TEXT_FONTS, textStyleAttrs, TRACK_MARKDOWN_MAX } from '@/lib/track-markdown';
import {
  blockRuleFor,
  inlineRuleFor,
  looksLikeMarkdown,
  nodesToMarkdown,
  renderEditorHtml,
  type BlockRule,
  type RtNode,
} from '@/lib/track-richtext';
import { safeHexColor } from '@/lib/track-color';
import { listCopyPayload } from '@/lib/track-list-copy';
import { mentionLabel, refCache, rememberMembers, resolveRefs, statusGlyph, type RefInfo } from './issueRefs';
import TrackIcon, { type TrackIconName } from './TrackIcon';
import { onDiagramThemeChange, syncEditorMermaid } from '../mermaid';

export interface MentionMember {
  id: string;
  name: string | null;
  email: string;
}

export interface UploadResult {
  url: string;
  filename: string;
  image: boolean;
}

export interface RichEditorHandle {
  focus: () => void;
  /** Reemplaza el contenido (p. ej. vaciar el composer después de comentar). */
  setMarkdown: (markdown: string) => void;
  getMarkdown: () => string;
}

interface RichEditorProps {
  /** Markdown inicial. Si cambia desde afuera (y no es lo que emitió el editor), se vuelve a cargar. */
  value: string;
  onChange: (markdown: string) => void;
  ariaLabel: string;
  placeholder?: string;
  testId?: string;
  members?: MentionMember[];
  /** Pegar, soltar o elegir archivos (imágenes): los sube y deja la imagen o el link. */
  onUpload?: (file: File) => Promise<UploadResult | null>;
  /** ⌘↵ fuera de una tarea (en una tarea, ⌘↵ la tilda, como en Linear). */
  onSubmit?: () => void;
  onEscape?: () => void;
  /** Backspace con el editor vacío (un solo párrafo sin texto): la descripción del issue vuelve al título, como Linear. */
  onBackspaceEmpty?: () => void;
  onFocus?: () => void;
  /** El foco salió del editor entero (no a su menú o barra). */
  onBlur?: () => void;
  autoFocus?: boolean;
  className?: string;
  /** Comentarios: alto mínimo chico. */
  compact?: boolean;
  /**
   * Comentar el texto elegido (descripción del issue, como Linear): suma
   * "Comentar" a la barra de la selección y recibe el texto y dónde está.
   */
  onComment?: (text: string, rect: DOMRect) => void;
  /**
   * Referencias a issues de Track ("#", issues en el menú de "@" y chips con
   * estado). false fuera de Track (notas y comentarios del CRM): "@" solo
   * sugiere personas y no se consulta Track.
   */
  issueRefs?: boolean;
  /** Barra de formato fija (negrita, cursiva, listas, link, mención), como el editor de notas de HubSpot. */
  toolbar?: boolean;
  /** Con la barra fija: suma color y tamaño de texto (emails, firma y notas del CRM). Por defecto no. */
  textStyle?: boolean;
  /**
   * Links `[[` a páginas de Docs: busca por título y ofrece crear una nueva.
   * Por defecto, igual que `issueRefs` (en Track sí, fuera de Track no).
   */
  docLinks?: boolean;
  /**
   * Crear la página desde `[[` (por ejemplo, como documento del project).
   * Sin esto, se crea una página de Docs del workspace.
   */
  onCreateDoc?: (title: string) => Promise<{ id: string; title: string } | null>;
}

type TriggerKind = 'slash' | 'mention' | 'issue' | 'doc';
interface Trigger {
  kind: TriggerKind;
  node: Text;
  start: number;
  query: string;
}

type SlashCmd = 'h1' | 'h2' | 'h3' | 'bullet' | 'numbered' | 'todo' | 'code' | 'quote' | 'toggle' | 'callout' | 'divider' | 'table' | 'image';
const SLASH: Array<{ cmd: SlashCmd; icon: TrackIconName; keywords: string; hint?: string }> = [
  { cmd: 'h1', icon: 'heading', keywords: 'heading title titulo título h1', hint: '#' },
  { cmd: 'h2', icon: 'heading', keywords: 'heading subtitle subtitulo h2', hint: '##' },
  { cmd: 'h3', icon: 'heading', keywords: 'heading h3', hint: '###' },
  { cmd: 'bullet', icon: 'list', keywords: 'bullet list lista viñetas', hint: '-' },
  { cmd: 'numbered', icon: 'numbered', keywords: 'numbered ordered numerada', hint: '1.' },
  { cmd: 'todo', icon: 'todo', keywords: 'todo checklist task tarea tareas check', hint: '[]' },
  { cmd: 'code', icon: 'code', keywords: 'code codigo código snippet', hint: '```' },
  { cmd: 'quote', icon: 'quote', keywords: 'quote cita citação', hint: '>' },
  { cmd: 'toggle', icon: 'toggle', keywords: 'toggle collapsible colapsable desplegable details section seccion sección recolhível', hint: '>>>' },
  { cmd: 'callout', icon: 'callout', keywords: 'callout note nota aviso info alert alerta destacado destaque' },
  { cmd: 'divider', icon: 'divider', keywords: 'divider separador line hr', hint: '---' },
  { cmd: 'table', icon: 'table', keywords: 'table tabla tabela' },
  { cmd: 'image', icon: 'image', keywords: 'image imagen imagem upload file archivo foto' },
];

const BLOCK_TAGS = new Set(['P', 'DIV', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'LI', 'PRE', 'BLOCKQUOTE']);
/** Contenedores con párrafos adentro: cita, callout y cuerpo de un colapsable. */
const BOX_SELECTOR = 'blockquote, [data-callout], [data-toggle-body]';

function emptyBlock(el: Element): boolean {
  return !(el.textContent ?? '').replace(/[\u200b\u00a0]/g, '').trim() && !el.querySelector('img, [data-md], hr, table');
}

function emptyParagraph(): HTMLParagraphElement {
  const p = document.createElement('p');
  p.appendChild(document.createElement('br'));
  return p;
}

interface Option {
  key: string;
  label: string;
  meta?: string;
  icon?: TrackIconName;
  swatch?: string;
  apply: () => void;
}

function exec(cmd: string, arg?: string): boolean {
  // execCommand sigue siendo la forma de editar un contenteditable sin romper
  // el ⌘Z nativo del navegador (todos los navegadores lo soportan).
  return document.execCommand(cmd, false, arg);
}

/** La clave del nombre de cada botón de estilo de la barra fija (y su `data-format`). */
const STYLE_LABEL = { color: 'textColor', size: 'textSize', font: 'textFont' } as const;

function caretRange(): Range | null {
  const sel = window.getSelection();
  return sel && sel.rangeCount ? sel.getRangeAt(0) : null;
}

/**
 * Editor visual de Track (descripción y comentarios), como el de Linear:
 * markdown que se convierte al tipear (`# `, `- `, `1. `, `[] `, `> `,
 * ``` ``` ```, **negrita**, `código`), "/" para insertar bloques, "@" para
 * personas e issues, "#" para issues, tareas que se tildan con clic o ⌘↵,
 * pegar o soltar imágenes y una barra flotante al seleccionar. Guarda
 * markdown (lib/track-richtext), el mismo que leen la API y los emails.
 */
const RichEditor = forwardRef<RichEditorHandle, RichEditorProps>(function RichEditor(
  {
    value,
    onChange,
    ariaLabel,
    placeholder,
    testId,
    members = [],
    onUpload,
    onSubmit,
    onEscape,
    onBackspaceEmpty,
    onFocus,
    onBlur,
    autoFocus,
    className = '',
    compact = false,
    onComment,
    issueRefs = true,
    toolbar: fixedToolbar = false,
    textStyle = false,
    docLinks = issueRefs,
    onCreateDoc,
  },
  ref,
) {
  const te = useTranslations('track.ux.editor');
  const onCommentRef = useRef(onComment);
  onCommentRef.current = onComment;
  const router = useRouter();
  const wrapRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastMd = useRef<string>('');
  const prevValue = useRef<string>(value);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const membersRef = useRef(members);
  membersRef.current = members;
  const issueRefsRef = useRef(issueRefs);
  issueRefsRef.current = issueRefs;
  // La lectura (MarkdownView) muestra las menciones con el nombre de estas personas.
  useEffect(() => rememberMembers(members), [members]);
  const [empty, setEmpty] = useState(!value.trim());
  const [trigger, setTrigger] = useState<Trigger | null>(null);
  const [active, setActive] = useState(0);
  const [issueHits, setIssueHits] = useState<RefInfo[]>([]);
  const [docHits, setDocHits] = useState<Array<{ id: string; title: string }>>([]);
  const onCreateDocRef = useRef(onCreateDoc);
  onCreateDocRef.current = onCreateDoc;
  const [menuPos, setMenuPos] = useState<{ top: number; left: number } | null>(null);
  const [toolbar, setToolbar] = useState<{ top: number; left: number } | null>(null);
  const [linkInput, setLinkInput] = useState<{ range: Range; value: string } | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [styleMenu, setStyleMenu] = useState<'color' | 'size' | 'font' | null>(null);
  const styleRef = useRef<HTMLSpanElement>(null);
  /** Lo elegido en el texto al abrir el menú: el color libre se escribe en un campo, que se lleva el foco y la selección. */
  const styleRange = useRef<Range | null>(null);
  /** El color libre que se está eligiendo (`#rrggbb`). */
  const [customColor, setCustomColor] = useState('#1a73e8');
  // El menú de color, de tamaño o de tipografía se cierra al tocar afuera.
  useEffect(() => {
    if (!styleMenu) return;
    const onDown = (e: PointerEvent) => {
      if (!styleRef.current?.contains(e.target as Node)) setStyleMenu(null);
    };
    // Esc cierra el menú y nada más, esté donde esté el foco (el botón de la
    // barra no se lo lleva): se atiende antes que nadie, así no cierra también
    // el formulario o el panel que contiene al editor.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      const inMenu = styleRef.current?.contains(document.activeElement) ?? false;
      setStyleMenu(null);
      // El foco estaba en un campo del menú, que deja de existir: vuelve al texto.
      if (inMenu) rootRef.current?.focus();
    };
    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    return () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
    };
  }, [styleMenu]);
  const [tooLong, setTooLong] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const menuId = `rte-${useId().replace(/:/g, '')}`;

  // ---------- contenido ----------

  /** Completa chips de issues (glifo de estado y título) y de personas (nombre). */
  const upgradeChips = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const refs = Array.from(root.querySelectorAll<HTMLElement>('[data-issue-ref]'));
    const paint = () => {
      for (const chip of refs) {
        if (chip.dataset.resolved) continue;
        const info = refCache.get(chip.dataset.issueRef!)?.info;
        if (!info) continue;
        chip.dataset.resolved = '1';
        chip.title = `${info.identifier} ${info.title}${info.status_name ? ` · ${info.status_name}` : ''}`;
        if (chip.tagName === 'A') continue;
        chip.innerHTML = `${statusGlyph(info)}<span class="track-chip-id"></span><span class="track-chip-title"></span>`;
        (chip.querySelector('.track-chip-id') as HTMLElement).textContent = info.identifier;
        (chip.querySelector('.track-chip-title') as HTMLElement).textContent = info.title;
      }
    };
    paint();
    const ids = Array.from(new Set(refs.map((r) => r.dataset.issueRef!).filter(Boolean)));
    if (ids.length && issueRefsRef.current) void resolveRefs(ids).then(paint);
    for (const chip of Array.from(root.querySelectorAll<HTMLElement>('[data-mention]'))) {
      const email = chip.dataset.mention!.slice(1).toLowerCase();
      const m = membersRef.current.find((x) => x.email.toLowerCase() === email);
      const label = m?.name ? `@${m.name}` : mentionLabel(chip.dataset.mention!);
      if (label) {
        chip.textContent = label;
        chip.title = chip.dataset.mention!.slice(1);
      }
    }
  }, []);

  // Bloques ```mermaid: debajo, la vista del diagrama (no se edita ni se guarda; components/mermaid.ts).
  const tm = useTranslations('common.mermaid');
  const mermaidLabels = useRef({ alt: '', error: '', unsupported: '', unavailable: '' });
  mermaidLabels.current = { alt: tm('alt'), error: tm('error'), unsupported: tm('unsupported'), unavailable: tm('unavailable') };
  const mermaidTimer = useRef<number | null>(null);
  const syncMermaid = useCallback((delay = 0) => {
    if (mermaidTimer.current) window.clearTimeout(mermaidTimer.current);
    const run = () => {
      mermaidTimer.current = null;
      const root = rootRef.current;
      if (root && root.querySelector('pre[data-lang], .rt-mermaid-preview')) syncEditorMermaid(root, mermaidLabels.current);
    };
    if (delay) mermaidTimer.current = window.setTimeout(run, delay);
    else run();
  }, []);
  useEffect(() => {
    // Otro tema: los diagramas se vuelven a dibujar.
    const off = onDiagramThemeChange(() => syncMermaid());
    return () => {
      off();
      if (mermaidTimer.current) window.clearTimeout(mermaidTimer.current);
    };
  }, [syncMermaid]);

  const load = useCallback(
    (markdown: string) => {
      const root = rootRef.current;
      if (!root) return;
      root.innerHTML = renderEditorHtml(markdown);
      lastMd.current = nodesToMarkdown(root as unknown as RtNode);
      setEmpty(!lastMd.current);
      setTooLong(lastMd.current.length > TRACK_MARKDOWN_MAX);
      upgradeChips();
      syncMermaid();
    },
    [upgradeChips, syncMermaid],
  );

  useLayoutEffect(() => {
    // Enter crea <p> (no <div>). Es un ajuste del documento: se fija una vez al
    // montar (en el foco reseteaba la selección del doble clic).
    exec('defaultParagraphSeparator', 'p');
    load(value);
    if (autoFocus) {
      const root = rootRef.current;
      if (root) {
        root.focus();
        const r = document.createRange();
        r.selectNodeContents(root);
        r.collapse(false);
        window.getSelection()?.removeAllRanges();
        window.getSelection()?.addRange(r);
      }
    }
    // Solo al montar: después manda `value` (efecto de abajo).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (value === prevValue.current) return;
    prevValue.current = value;
    if (value === lastMd.current) return;
    load(value);
  }, [value, load]);

  const emit = useCallback(() => {
    const root = rootRef.current;
    if (!root) return;
    const md = nodesToMarkdown(root as unknown as RtNode);
    const isEmpty = !md && !root.querySelector('img, hr, table, li, pre, [data-toggle], [data-callout]');
    setEmpty(isEmpty);
    setTooLong(md.length > TRACK_MARKDOWN_MAX);
    // El diagrama se vuelve a dibujar (o vuelve, si se borró su vista) cuando se deja de escribir un momento.
    syncMermaid(700);
    if (md === lastMd.current) return;
    lastMd.current = md;
    prevValue.current = md;
    onChangeRef.current(md);
  }, [syncMermaid]);

  useImperativeHandle(
    ref,
    () => ({
      focus: () => rootRef.current?.focus(),
      setMarkdown: (md: string) => {
        prevValue.current = md;
        load(md);
      },
      getMarkdown: () => lastMd.current,
    }),
    [load],
  );

  // ---------- helpers de selección ----------

  function currentBlock(): HTMLElement | null {
    const root = rootRef.current;
    let n: Node | null = caretRange()?.startContainer ?? null;
    while (n && n !== root) {
      if (n.nodeType === 1 && BLOCK_TAGS.has(n.nodeName)) return n as HTMLElement;
      n = n.parentNode;
    }
    return null;
  }

  function textBefore(block: Node): string {
    const r = caretRange();
    if (!r) return '';
    const pre = document.createRange();
    pre.setStart(block, 0);
    pre.setEnd(r.startContainer, r.startOffset);
    return pre.toString();
  }

  function placeCaret(node: Node, offset: number) {
    const r = document.createRange();
    r.setStart(node, offset);
    r.collapse(true);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(r);
  }

  function selectFromBlockStart(block: Node) {
    const r = caretRange();
    if (!r) return;
    const sel = document.createRange();
    sel.setStart(block, 0);
    sel.setEnd(r.startContainer, r.startOffset);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(sel);
  }

  function closestTask(): HTMLLIElement | null {
    const n = caretRange()?.startContainer ?? null;
    const el = (n?.nodeType === 1 ? n : n?.parentElement) as HTMLElement | null;
    const li = el?.closest('li');
    return li && rootRef.current?.contains(li) && li.hasAttribute('data-task') ? (li as HTMLLIElement) : null;
  }

  function ensureTrailingNewline(pre: HTMLElement) {
    if (!(pre.textContent ?? '').endsWith('\n')) pre.appendChild(document.createTextNode('\n'));
  }

  // ---------- bloques ----------

  function caretAtEnd(el: Node) {
    const r = document.createRange();
    r.selectNodeContents(el);
    r.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(r);
  }

  /**
   * Mete en párrafos el contenido suelto de una cita (formatBlock arma
   * `<blockquote>texto</blockquote>`): así Enter parte párrafos adentro y una
   * línea vacía sale de la cita, como en Linear. Conserva el cursor.
   */
  function wrapLoose(box: HTMLElement) {
    const r = caretRange();
    const sc = r?.startContainer ?? null;
    const so = r?.startOffset ?? 0;
    const caretChild = sc === box ? box.childNodes[so] ?? null : null;
    let p: HTMLElement | null = null;
    let caretP: HTMLElement | null = null;
    for (const child of Array.from(box.childNodes)) {
      const isBlockEl = child.nodeType === 1 && (BLOCK_TAGS.has(child.nodeName) || ['UL', 'OL', 'TABLE', 'HR'].includes(child.nodeName));
      if (isBlockEl) {
        p = null;
        continue;
      }
      if (!p) {
        p = document.createElement('p');
        box.insertBefore(p, child);
      }
      if (child === caretChild) caretP = p;
      p.appendChild(child);
    }
    for (const el of Array.from(box.children)) {
      if (el.tagName === 'P' && !el.childNodes.length) el.appendChild(document.createElement('br'));
    }
    if (!box.firstChild) box.appendChild(emptyParagraph());
    if (sc && sc !== box && box.contains(sc)) placeCaret(sc, so);
    else if (caretP) placeCaret(caretP, 0);
    else if (sc === box) {
      const target = box.children[Math.min(so, box.children.length - 1)] ?? box.firstElementChild;
      if (target) caretAtEnd(target);
    }
  }

  /** Reemplaza el párrafo del cursor por un colapsable o un callout, con su texto adentro. */
  function wrapBlock(kind: 'toggle' | 'callout') {
    const block = currentBlock();
    if (!block || (block.tagName !== 'P' && block.tagName !== 'DIV') || block === rootRef.current) return;
    const hasText = !emptyBlock(block);
    const moved = document.createDocumentFragment();
    while (block.firstChild) moved.appendChild(block.firstChild);
    const wrap = document.createElement('div');
    let caretIn: HTMLElement;
    if (kind === 'toggle') {
      wrap.className = 'track-toggle';
      wrap.setAttribute('data-toggle', '1');
      wrap.setAttribute('data-open', 'true');
      const title = document.createElement('p');
      title.className = 'track-toggle-title';
      title.setAttribute('data-toggle-title', '1');
      if (hasText) title.appendChild(moved);
      else title.appendChild(document.createElement('br'));
      const body = document.createElement('div');
      body.className = 'track-toggle-body';
      body.setAttribute('data-toggle-body', '1');
      body.appendChild(emptyParagraph());
      wrap.append(title, body);
      caretIn = title;
    } else {
      wrap.className = 'track-callout';
      wrap.setAttribute('data-callout', 'note');
      const p = document.createElement('p');
      if (hasText) p.appendChild(moved);
      else p.appendChild(document.createElement('br'));
      wrap.appendChild(p);
      caretIn = p;
    }
    block.replaceWith(wrap);
    if (!wrap.nextSibling) wrap.after(emptyParagraph());
    if (hasText) caretAtEnd(caretIn);
    else placeCaret(caretIn, 0);
  }

  /** Enter dentro de un párrafo de un contenedor: lo parte en dos en el cursor. */
  function splitParagraph(para: HTMLElement) {
    const r = caretRange();
    if (!r) return;
    r.deleteContents();
    const tail = document.createRange();
    tail.setStart(r.startContainer, r.startOffset);
    tail.setEnd(para, para.childNodes.length);
    const p = document.createElement('p');
    p.appendChild(tail.extractContents());
    if (emptyBlock(p)) p.replaceChildren(document.createElement('br'));
    if (emptyBlock(para) && !para.querySelector('br')) para.appendChild(document.createElement('br'));
    para.after(p);
    placeCaret(p, 0);
  }

  /** Línea vacía al final de una cita, un callout o un colapsable: Enter sale del bloque. */
  function exitBox(box: HTMLElement, para: HTMLElement) {
    const outer = box.hasAttribute('data-toggle-body') ? ((box.closest('[data-toggle]') as HTMLElement | null) ?? box) : box;
    para.remove();
    if (!box.firstElementChild) {
      if (box.hasAttribute('data-toggle-body')) box.appendChild(emptyParagraph());
      else if (outer === box && !(box.textContent ?? '').trim()) box.remove();
    }
    const p = emptyParagraph();
    if (outer.isConnected) outer.after(p);
    else rootRef.current?.appendChild(p);
    placeCaret(p, 0);
  }

  /** Convierte el bloque del cursor (ya sin el prefijo tipeado). */
  function applyBlock(rule: BlockRule | { kind: 'divider' } | { kind: 'table' } | { kind: 'callout' }) {
    switch (rule.kind) {
      case 'heading':
        exec('formatBlock', `h${rule.level}`);
        break;
      case 'quote': {
        exec('formatBlock', 'blockquote');
        const quote = currentBlock()?.closest('blockquote') as HTMLElement | null;
        if (quote) wrapLoose(quote);
        break;
      }
      case 'toggle':
      case 'callout':
        wrapBlock(rule.kind);
        break;
      case 'bullet':
        if (!currentBlock()?.closest('ul')) exec('insertUnorderedList');
        break;
      case 'numbered':
        if (!currentBlock()?.closest('ol')) exec('insertOrderedList');
        break;
      case 'todo': {
        let li = currentBlock()?.closest('li') as HTMLLIElement | null;
        if (!li) {
          exec('insertUnorderedList');
          li = currentBlock()?.closest('li') as HTMLLIElement | null;
        }
        if (li) {
          li.setAttribute('data-task', '1');
          li.setAttribute('data-checked', rule.checked ? 'true' : 'false');
        }
        break;
      }
      case 'code': {
        exec('formatBlock', 'pre');
        const pre = currentBlock()?.closest('pre') as HTMLElement | null;
        if (pre) {
          if (rule.lang) pre.setAttribute('data-lang', rule.lang);
          ensureTrailingNewline(pre);
        }
        break;
      }
      case 'divider':
        exec('insertHTML', '<hr><p><br></p>');
        break;
      case 'table':
        exec(
          'insertHTML',
          '<table><thead><tr><th><br></th><th><br></th></tr></thead><tbody><tr><td><br></td><td><br></td></tr></tbody></table><p><br></p>',
        );
        break;
    }
  }

  // ---------- menú "/", "@" y "#" ----------

  const wantsIssues = issueRefs && trigger && (trigger.kind === 'issue' || trigger.kind === 'mention');
  const issueQuery = wantsIssues ? trigger.query : null;
  useEffect(() => {
    if (issueQuery === null) {
      setIssueHits([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      const sp = new URLSearchParams({ pageSize: '6' });
      if (issueQuery) sp.set('q', issueQuery);
      void fetch(`/api/track/issues?${sp.toString()}`)
        .then((r) => (r.ok ? (r.json() as Promise<{ rows: RefInfo[] }>) : { rows: [] }))
        .then((d) => alive && setIssueHits(d.rows.slice(0, 6)))
        .catch(() => alive && setIssueHits([]));
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [issueQuery]);

  // `[[`: páginas de Docs por título (sin texto, las editadas hace poco).
  const docQuery = trigger && trigger.kind === 'doc' ? trigger.query.trim() : null;
  useEffect(() => {
    if (docQuery === null) {
      setDocHits([]);
      return;
    }
    let alive = true;
    const timer = window.setTimeout(() => {
      const url = docQuery ? `/api/docs/search?q=${encodeURIComponent(docQuery)}` : '/api/docs/search?recent=1';
      void fetch(url)
        .then((r) => (r.ok ? (r.json() as Promise<{ rows: Array<{ id: string; title: string; row_id?: string }> }>) : { rows: [] }))
        .then((d) => alive && setDocHits(d.rows.filter((r) => !r.row_id).slice(0, 6)))
        .catch(() => alive && setDocHits([]));
    }, 120);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [docQuery]);

  /** Link a una página de Docs donde estaba el `[[query`. */
  function insertDocLink(page: { id: string; title: string }) {
    const label = page.title.trim() || te('docUntitled');
    exec('insertHTML', `<a href="/app/docs/${encodeURIComponent(page.id)}">${escapeHtml(label)}</a>&nbsp;`);
  }

  async function createDocPage(title: string): Promise<{ id: string; title: string } | null> {
    if (onCreateDocRef.current) return onCreateDocRef.current(title);
    const res = await fetch('/api/docs/pages', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title }) }).catch(() => null);
    if (!res || !res.ok) return null;
    const page = (await res.json().catch(() => null)) as { id?: string; title?: string } | null;
    return page?.id ? { id: page.id, title: page.title ?? title } : null;
  }

  function selectTrigger(t: Trigger) {
    const r = caretRange();
    const range = document.createRange();
    range.setStart(t.node, t.start);
    if (r && r.startContainer === t.node) range.setEnd(t.node, r.startOffset);
    else range.setEnd(t.node, Math.min(t.node.length, t.start + (t.kind === 'doc' ? 2 : 1) + t.query.length));
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  }

  // El chip va en el lugar del cursor, dentro del párrafo o ítem actual (insertHTML
  // de Chrome a veces parte el bloque y deja el chip afuera del <p>), seguido de
  // un espacio con el cursor después, como en Linear.
  function insertChip(html: string) {
    const root = rootRef.current;
    const sel = window.getSelection();
    const range = sel && sel.rangeCount ? sel.getRangeAt(0) : null;
    if (!root || !range || !root.contains(range.startContainer)) {
      exec('insertHTML', `${html}&nbsp;`);
    } else {
      const tpl = document.createElement('template');
      tpl.innerHTML = html.trim();
      const chip = tpl.content.firstChild;
      if (!chip) return;
      range.deleteContents();
      let at = range;
      // Si el cursor quedó directo en la raíz (bloque vacío), el chip va en un párrafo.
      if (range.startContainer === root) {
        const p = document.createElement('p');
        range.insertNode(p);
        at = document.createRange();
        at.setStart(p, 0);
      }
      const space = document.createTextNode(' ');
      at.insertNode(space);
      at.insertNode(chip);
      // Un <br> de relleno del bloque vacío ya no hace falta.
      const next = space.nextSibling;
      if (next && next.nodeName === 'BR' && !next.nextSibling) next.parentNode?.removeChild(next);
      const after = document.createRange();
      after.setStart(space, 1);
      after.collapse(true);
      sel!.removeAllRanges();
      sel!.addRange(after);
    }
    upgradeChips();
    emit();
  }

  const options: Option[] = useMemo(() => {
    if (!trigger) return [];
    const q = trigger.query.toLowerCase();
    const run = (fn: () => void) => () => {
      const t = trigger;
      setTrigger(null);
      rootRef.current?.focus();
      selectTrigger(t);
      exec('delete');
      fn();
      emit();
    };
    if (trigger.kind === 'slash') {
      return SLASH.filter((s) => (s.cmd !== 'image' || onUpload) && (!q || te(`slash.${s.cmd}`).toLowerCase().includes(q) || s.keywords.includes(q))).map((s) => ({
        key: s.cmd,
        label: te(`slash.${s.cmd}`),
        meta: s.hint,
        icon: s.icon,
        apply: run(() => {
          if (s.cmd === 'image') fileRef.current?.click();
          else if (s.cmd === 'h1' || s.cmd === 'h2' || s.cmd === 'h3') applyBlock({ kind: 'heading', level: Number(s.cmd[1]) as 1 | 2 | 3 });
          else if (s.cmd === 'todo') applyBlock({ kind: 'todo', checked: false });
          else if (s.cmd === 'code') applyBlock({ kind: 'code', lang: '' });
          else if (s.cmd === 'callout') applyBlock({ kind: 'callout' });
          else applyBlock({ kind: s.cmd } as BlockRule);
        }),
      }));
    }
    if (trigger.kind === 'doc') {
      const title = trigger.query.trim();
      const pages: Option[] = docHits.map((d) => ({
        key: `d:${d.id}`,
        label: d.title.trim() || te('docUntitled'),
        icon: 'doc' as const,
        apply: run(() => insertDocLink(d)),
      }));
      if (!title) return pages;
      return [
        ...pages,
        {
          key: 'd:new',
          label: te('docCreate', { title }),
          icon: 'plus' as const,
          apply: run(() => {
            // Se crea y el link va donde quedó el cursor al elegir.
            const at = caretRange()?.cloneRange() ?? null;
            void createDocPage(title).then((page) => {
              const root = rootRef.current;
              if (!page || !root) return;
              root.focus();
              if (at && root.contains(at.startContainer)) {
                window.getSelection()?.removeAllRanges();
                window.getSelection()?.addRange(at);
              }
              insertDocLink(page);
              emit();
            });
          }),
        },
      ];
    }
    const people: Option[] =
      trigger.kind === 'mention'
        ? members
            .filter((m) => !q || m.email.toLowerCase().includes(q) || (m.name ?? '').toLowerCase().includes(q))
            .slice(0, 6)
            .map((m) => ({
              key: `u:${m.id}`,
              label: m.name ?? m.email,
              meta: m.email,
              icon: 'user' as const,
              apply: run(() => {
                const md = escapeHtml(`@${m.email}`);
                insertChip(`<span class="track-chip track-chip-mention" contenteditable="false" data-md="${md}" data-mention="${md}">@${escapeHtml(m.name ?? m.email)}</span>`);
              }),
            }))
        : [];
    const issues: Option[] = issueHits.map((i) => ({
      key: `i:${i.id}`,
      label: `${i.identifier} ${i.title}`,
      swatch: i.status_color ? safeHexColor(i.status_color, '#767676') : undefined,
      meta: i.status_name ?? undefined,
      apply: run(() => {
        refCache.set(i.identifier, { at: Date.now(), info: i });
        const id = escapeHtml(i.identifier);
        insertChip(`<span class="track-chip track-chip-issue" contenteditable="false" data-md="${id}" data-issue-ref="${id}">${id}</span>`);
      }),
    }));
    return [...people, ...issues];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trigger, members, issueHits, docHits, te]);

  useEffect(() => {
    if (active >= options.length) setActive(0);
  }, [options.length, active]);

  function refreshTrigger() {
    const r = caretRange();
    const root = rootRef.current;
    if (!r || !r.collapsed || !root || r.startContainer.nodeType !== 3 || !root.contains(r.startContainer)) {
      setTrigger(null);
      return;
    }
    const node = r.startContainer as Text;
    if (node.parentElement?.closest('pre, code')) {
      setTrigger(null);
      return;
    }
    const before = node.data.slice(0, r.startOffset);
    // `[[título`: link a una página de Docs (el título puede tener espacios).
    const d = docLinks ? /\[\[([^[\]\n]{0,60})$/.exec(before) : null;
    const m = d ? null : /(^|[\s ])([/@#])([^\s/@#]{0,40})$/.exec(before);
    if (!d && !m) {
      setTrigger(null);
      return;
    }
    const kind: TriggerKind = d ? 'doc' : m![2] === '/' ? 'slash' : m![2] === '@' ? 'mention' : 'issue';
    if (kind === 'issue' && !issueRefs) {
      setTrigger(null);
      return;
    }
    const start = d ? d.index : m!.index + m![1].length;
    const query = d ? d[1] : m![3];
    // "/" solo al empezar un bloque o después de un espacio (no en una URL a medias).
    setTrigger((prev) => {
      if (!prev || prev.kind !== kind || prev.node !== node || prev.start !== start) setActive(0);
      return { kind, node, start, query };
    });
    const rect = (() => {
      const probe = document.createRange();
      probe.setStart(node, start);
      probe.setEnd(node, Math.min(node.length, start + 1));
      return probe.getBoundingClientRect();
    })();
    const wrap = wrapRef.current?.getBoundingClientRect();
    if (wrap) {
      const width = Math.min(300, wrap.width);
      setMenuPos({ top: rect.bottom - wrap.top + 4, left: Math.max(0, Math.min(rect.left - wrap.left, wrap.width - width)) });
    }
  }

  // ---------- barra flotante al seleccionar ----------

  useEffect(() => {
    const onSel = () => {
      const root = rootRef.current;
      const wrap = wrapRef.current;
      const r = caretRange();
      if (!root || !wrap || !r || r.collapsed || !root.contains(r.commonAncestorContainer)) {
        setToolbar(null);
        return;
      }
      if ((r.commonAncestorContainer.parentElement ?? (r.commonAncestorContainer as HTMLElement)).closest?.('pre')) {
        setToolbar(null);
        return;
      }
      const rect = r.getBoundingClientRect();
      const w = wrap.getBoundingClientRect();
      // Ancho aproximado de la barra (un botón más desde el subrayado), para centrarla sin salirse.
      const width = onCommentRef.current ? 298 : 262;
      // Arriba de la selección (como Linear); si no entra en la pantalla, abajo.
      setToolbar({
        top: rect.top - 40 < 0 ? rect.bottom - w.top + 6 : rect.top - w.top - 40,
        left: Math.max(0, Math.min(rect.left - w.left + rect.width / 2 - width / 2, w.width - width)),
      });
    };
    document.addEventListener('selectionchange', onSel);
    return () => document.removeEventListener('selectionchange', onSel);
  }, []);

  function format(kind: 'bold' | 'italic' | 'underline' | 'strike' | 'code' | 'link') {
    rootRef.current?.focus();
    if (kind === 'bold') exec('bold');
    else if (kind === 'italic') exec('italic');
    else if (kind === 'underline') exec('underline');
    else if (kind === 'strike') exec('strikeThrough');
    else if (kind === 'code') {
      const r = caretRange();
      const text = r?.toString() ?? '';
      if (text) exec('insertHTML', `<code>${escapeHtml(text)}</code>​`);
    } else {
      const r = caretRange();
      if (r && !r.collapsed) setLinkInput({ range: r.cloneRange(), value: '' });
      return;
    }
    emit();
  }

  /**
   * Color, tamaño o tipografía del texto elegido (dentro de un mismo párrafo). `null` vuelve al de siempre: si la
   * selección está dentro de un tramo con ese estilo, se lo saca al tramo entero.
   */
  function applyTextStyle(kind: 'color' | 'size' | 'font', value: string | null) {
    setStyleMenu(null);
    const root = rootRef.current;
    // La selección de cuando se abrió el menú, si el foco se fue a un campo del menú (el color libre).
    const saved = styleRange.current;
    styleRange.current = null;
    let r = caretRange();
    if (root && saved && (!r || r.collapsed || !root.contains(r.commonAncestorContainer)) && root.contains(saved.commonAncestorContainer)) {
      root.focus();
      const sel = window.getSelection();
      sel?.removeAllRanges();
      sel?.addRange(saved);
      r = saved;
    }
    if (!root || !r || r.collapsed || !root.contains(r.commonAncestorContainer)) return;
    const name = kind === 'color' ? 'data-color' : kind === 'size' ? 'data-size' : 'data-font';
    const STYLED = 'span[data-color], span[data-size], span[data-font]';
    const styleOf = (el: Element) => ({ 'data-color': el.getAttribute('data-color'), 'data-size': el.getAttribute('data-size'), 'data-font': el.getAttribute('data-font') });
    const attrsOf = (st: Record<string, string | null | undefined>) => textStyleAttrs({ color: st['data-color'], size: st['data-size'], font: st['data-font'] });
    const restyle = (el: Element) => {
      el.removeAttribute(name);
      const a = attrsOf(styleOf(el));
      if (!a.cls) {
        el.replaceWith(...Array.from(el.childNodes));
        return;
      }
      el.className = a.cls;
      if (a.style) el.setAttribute('style', a.style);
      else el.removeAttribute('style');
    };
    const frag = r.cloneContents();
    if (frag.querySelector('p, div, li, h1, h2, h3, h4, h5, h6, pre, blockquote, ul, ol, table, hr')) return;
    root.focus();
    const start = r.startContainer.nodeType === 1 ? (r.startContainer as Element) : r.startContainer.parentElement;
    const around = start?.closest(`span[${name}]`);
    if (!value && around && root.contains(around)) {
      restyle(around);
      emit();
      return;
    }
    const holder = document.createElement('div');
    holder.appendChild(frag);
    holder.querySelectorAll(`span[${name}]`).forEach(restyle);
    // Dos tramos seguidos que quedaron con el mismo estilo se unen en uno.
    holder.querySelectorAll(STYLED).forEach((el) => {
      const prev = el.previousSibling;
      if (!(prev instanceof HTMLElement) || prev.tagName !== 'SPAN') return;
      if ((['data-color', 'data-size', 'data-font'] as const).some((k) => prev.getAttribute(k) !== el.getAttribute(k))) return;
      el.prepend(...Array.from(prev.childNodes));
      prev.remove();
    });
    const html = holder.innerHTML;
    if (!html) return;
    const span = (inner: string, st: Record<string, string | null | undefined>) => {
      const a = attrsOf(st);
      if (!inner || !a.cls) return inner;
      return `<span${a.data} class="${a.cls}"${a.style ? ` style="${a.style}"` : ''}>${inner}</span>`;
    };
    // La selección está dentro de un tramo que ya tiene estilo: el navegador no
    // anida un tramo adentro de otro (lo descarta), así que se reemplaza el
    // tramo entero por sus partes: lo de antes y lo de después como estaban, y
    // lo elegido con el estilo nuevo más el otro que ya tenía.
    const found = start?.closest(STYLED);
    const host = found && root.contains(found) && found.contains(r.commonAncestorContainer) ? found : null;
    if (!host) {
      exec('insertHTML', span(html, { [name]: value }));
      emit();
      return;
    }
    const own = styleOf(host);
    const side = (before: boolean) => {
      const part = document.createRange();
      part.selectNodeContents(host);
      if (before) part.setEnd(r.startContainer, r.startOffset);
      else part.setStart(r.endContainer, r.endOffset);
      const box = document.createElement('div');
      box.appendChild(part.cloneContents());
      return box.innerHTML;
    };
    const out = span(side(true), own) + span(html, { ...own, [name]: value }) + span(side(false), own);
    const whole = document.createRange();
    whole.selectNode(host);
    const sel = window.getSelection();
    sel?.removeAllRanges();
    sel?.addRange(whole);
    exec('insertHTML', out);
    emit();
  }

  function applyLink() {
    if (!linkInput) return;
    const url = linkInput.value.trim();
    const range = linkInput.range;
    setLinkInput(null);
    rootRef.current?.focus();
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
    const href = !url ? '' : /^(https?:\/\/|mailto:|\/)/i.test(url) ? url : `https://${url}`;
    if (href && range.collapsed) exec('insertHTML', `<a href="${escapeHtml(href)}">${escapeHtml(url)}</a>&nbsp;`);
    else if (href) exec('createLink', href);
    emit();
  }

  // ---------- barra fija ----------

  /** El cursor quedó afuera del editor (clic en la barra sin haber escrito): va al final. */
  function ensureCaret() {
    const root = rootRef.current;
    if (!root) return;
    root.focus();
    const r = caretRange();
    if (r && root.contains(r.startContainer)) return;
    const end = document.createRange();
    end.selectNodeContents(root);
    end.collapse(false);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(end);
  }

  function blockFromBar(rule: BlockRule) {
    ensureCaret();
    applyBlock(rule);
    emit();
  }

  /** Link: con texto elegido, pide la URL y lo enlaza; sin selección, inserta la URL como link. */
  function linkFromBar() {
    ensureCaret();
    const r = caretRange();
    if (r) setLinkInput({ range: r.cloneRange(), value: '' });
  }

  function mentionFromBar() {
    ensureCaret();
    const r = caretRange();
    const node = r?.startContainer;
    const prev = node && node.nodeType === 3 ? (node as Text).data.charAt(r.startOffset - 1) : '';
    exec('insertText', prev && !/\s/.test(prev) ? ' @' : '@');
    refreshTrigger();
    emit();
  }

  // ---------- archivos ----------

  async function uploadFiles(files: File[]) {
    if (!onUpload || files.length === 0) return;
    setUploadError(null);
    for (const file of files) {
      const key = `up${Math.random().toString(36).slice(2, 8)}`;
      rootRef.current?.focus();
      exec(
        'insertHTML',
        `<span class="track-uploading" contenteditable="false" data-md="" data-upload="${key}">${escapeHtml(te('uploading', { name: file.name }))}</span>`,
      );
      const result = await onUpload(file).catch(() => null);
      const holder = rootRef.current?.querySelector(`[data-upload="${key}"]`);
      if (!holder) continue;
      if (!result) {
        holder.remove();
        setUploadError(te('uploadError', { name: file.name }));
        emit();
        continue;
      }
      const el = result.image ? document.createElement('img') : document.createElement('a');
      if (el instanceof HTMLImageElement) {
        el.src = result.url;
        el.alt = result.filename;
      } else {
        (el as HTMLAnchorElement).href = result.url;
        el.textContent = result.filename;
      }
      holder.replaceWith(el);
      emit();
    }
  }

  // ---------- eventos ----------

  function onInput(e: React.FormEvent<HTMLDivElement>) {
    const native = e.nativeEvent as InputEvent;
    const root = rootRef.current!;
    // Texto suelto en la raíz (todo borrado): vuelve a un párrafo.
    if (!currentBlock() && root.textContent) exec('formatBlock', 'p');
    if (native.inputType === 'insertText' && native.data) {
      const block = currentBlock();
      const inCode = Boolean(block?.closest('pre'));
      if (block && !inCode && (native.data === ' ' || native.data === '`')) {
        const prefix = textBefore(block);
        const rule = blockRuleFor(prefix.replace(/ /g, ' '));
        // El título de un colapsable es una línea: ahí no se arman bloques.
        const blockOk =
          !block.hasAttribute('data-toggle-title') &&
          (block.tagName === 'P' || block.tagName === 'DIV' || (rule?.kind === 'todo' && block.tagName === 'LI'));
        if (rule && blockOk && (rule.kind !== 'code' || native.data === '`')) {
          selectFromBlockStart(block);
          exec('delete');
          applyBlock(rule);
          setTrigger(null);
          emit();
          return;
        }
      }
      const r = caretRange();
      if (!inCode && r && r.startContainer.nodeType === 3 && '*_~`+'.includes(native.data) && !r.startContainer.parentElement?.closest('code')) {
        const node = r.startContainer as Text;
        const rule = inlineRuleFor(node.data.slice(0, r.startOffset));
        if (rule) {
          const range = document.createRange();
          range.setStart(node, rule.start);
          range.setEnd(node, r.startOffset);
          window.getSelection()?.removeAllRanges();
          window.getSelection()?.addRange(range);
          exec('insertHTML', `<${rule.tag}>${escapeHtml(rule.text)}</${rule.tag}>​`);
        }
      }
    }
    if (native.inputType === 'insertParagraph') {
      // Ítem nuevo de una lista de tareas: sin tildar.
      const li = closestTask();
      if (li && !(li.textContent ?? '').trim()) li.setAttribute('data-checked', 'false');
    }
    refreshTrigger();
    emit();
  }

  function toggleTask(li: HTMLElement) {
    li.setAttribute('data-checked', li.getAttribute('data-checked') === 'true' ? 'false' : 'true');
    emit();
  }

  function onKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    const menuOpen = trigger && options.length > 0;
    if (menuOpen) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        setActive((i) => (i + (e.key === 'ArrowDown' ? 1 : options.length - 1)) % options.length);
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        options[active]?.apply();
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setTrigger(null);
        return;
      }
    }
    const mod = e.metaKey || e.ctrlKey;
    const block = currentBlock();
    if (e.key === 'Escape' && styleMenu) {
      // Con el menú de color, tamaño o tipografía abierto, Esc cierra el menú y nada más.
      e.preventDefault();
      e.stopPropagation();
      setStyleMenu(null);
      return;
    }
    if (e.key === 'Escape') {
      e.stopPropagation();
      if (onEscape) {
        e.preventDefault();
        onEscape();
      } else rootRef.current?.blur();
      return;
    }
    if (e.key === 'Backspace' && onBackspaceEmpty && !mod && !e.altKey && !e.shiftKey) {
      const root = rootRef.current;
      // Vacío de verdad: nada o un solo párrafo sin texto (una lista, cita o título vacíos se deshacen como siempre).
      const kids = root ? Array.from(root.children) : [];
      if (root && emptyBlock(root) && (kids.length === 0 || (kids.length === 1 && kids[0].tagName === 'P'))) {
        e.preventDefault();
        onBackspaceEmpty();
        return;
      }
    }
    if (e.key === 'Enter' && mod) {
      e.preventDefault();
      e.stopPropagation();
      const li = closestTask();
      if (li) toggleTask(li);
      else onSubmit?.();
      return;
    }
    if (e.key === 'Enter' && !e.shiftKey && !e.altKey) {
      const pre = block?.closest('pre') as HTMLElement | null;
      if (pre) {
        e.preventDefault();
        ensureTrailingNewline(pre);
        const before = textBefore(pre);
        const full = pre.textContent ?? '';
        // Línea vacía al final del bloque: Enter sale del código.
        if (before.length >= full.length - 1 && before.endsWith('\n')) {
          const code = (pre.querySelector('code') as HTMLElement | null) ?? pre;
          code.textContent = `${before.slice(0, -1)}${full.slice(before.length)}`;
          ensureTrailingNewline(pre);
          const p = document.createElement('p');
          p.appendChild(document.createElement('br'));
          // Debajo de la vista del diagrama, si tiene (así no salta cuando la vista vuelve a su lugar).
          const next = pre.nextElementSibling;
          (next?.classList.contains('rt-mermaid-preview') ? next : pre).after(p);
          placeCaret(p, 0);
        } else {
          // Salto de línea como texto (no <br>): así el bloque guarda el código tal cual.
          const r = caretRange();
          if (r) {
            r.deleteContents();
            const nl = document.createTextNode('\n');
            r.insertNode(nl);
            const after = document.createRange();
            after.setStartAfter(nl);
            after.collapse(true);
            window.getSelection()?.removeAllRanges();
            window.getSelection()?.addRange(after);
          }
        }
        emit();
        return;
      }
      if (block && (block.tagName === 'P' || block.tagName === 'DIV') && (block.textContent ?? '').trim() === '---') {
        e.preventDefault();
        block.textContent = '';
        placeCaret(block, 0);
        applyBlock({ kind: 'divider' });
        emit();
        return;
      }
      // Título de un colapsable: Enter baja al cuerpo (y lo abre).
      if (block?.hasAttribute('data-toggle-title')) {
        e.preventDefault();
        const toggle = block.parentElement as HTMLElement;
        let body = toggle.querySelector<HTMLElement>(':scope > [data-toggle-body]');
        if (!body) {
          body = document.createElement('div');
          body.className = 'track-toggle-body';
          body.setAttribute('data-toggle-body', '1');
          toggle.appendChild(body);
        }
        toggle.setAttribute('data-open', 'true');
        const r = caretRange();
        const tail = document.createRange();
        if (r) tail.setStart(r.startContainer, r.startOffset);
        tail.setEnd(block, block.childNodes.length);
        const rest = tail.extractContents();
        if (emptyBlock(block)) block.replaceChildren(document.createElement('br'));
        const first = body.firstElementChild as HTMLElement | null;
        const restEmpty = !(rest.textContent ?? '').trim() && !(rest as DocumentFragment).querySelector?.('img, [data-md]');
        if (restEmpty && first && first.tagName === 'P' && emptyBlock(first)) {
          placeCaret(first, 0);
        } else {
          const p = document.createElement('p');
          if (restEmpty) p.appendChild(document.createElement('br'));
          else p.appendChild(rest);
          body.prepend(p);
          placeCaret(p, 0);
        }
        emit();
        return;
      }
      // Cita, callout o cuerpo de un colapsable: Enter parte el párrafo y una
      // línea vacía al final sale del bloque (lo que sigue ya no queda adentro).
      const box = block?.closest(BOX_SELECTOR) as HTMLElement | null;
      if (box && block && block.tagName !== 'LI' && rootRef.current?.contains(box)) {
        e.preventDefault();
        let para: HTMLElement | null = block === box ? null : block;
        if (!para) {
          wrapLoose(box);
          const now = currentBlock();
          para = now && now !== box ? now : null;
        }
        if (para) {
          if (emptyBlock(para) && para.parentElement === box && !para.nextElementSibling) exitBox(box, para);
          else splitParagraph(para);
        }
        emit();
        return;
      }
    }
    if (e.key === 'Backspace' && !mod && block) {
      const r = caretRange();
      // Al principio del bloque que sigue a un diagrama: el cursor pasa al final del código (la vista no se borra).
      if (r?.collapsed && textBefore(block) === '' && !block.querySelector('img') && block.previousElementSibling?.classList.contains('rt-mermaid-preview')) {
        const pre = block.previousElementSibling.previousElementSibling;
        if (pre?.tagName === 'PRE') {
          e.preventDefault();
          const code = pre.querySelector('code') ?? pre;
          const end = document.createRange();
          end.selectNodeContents(code);
          end.collapse(false);
          const sel = window.getSelection();
          sel?.removeAllRanges();
          sel?.addRange(end);
          if (!(block.textContent ?? '').trim() && !block.querySelector('img, hr, table')) {
            block.remove();
            emit();
          }
          return;
        }
      }
      if (r?.collapsed && textBefore(block) === '') {
        const tag = block.tagName;
        // Título de un colapsable vacío por dentro: vuelve a ser un párrafo.
        if (block.hasAttribute('data-toggle-title')) {
          e.preventDefault();
          const toggle = block.parentElement as HTMLElement;
          const body = toggle.querySelector<HTMLElement>(':scope > [data-toggle-body]');
          if (!body || emptyBlock(body)) {
            const p = document.createElement('p');
            while (block.firstChild) p.appendChild(block.firstChild);
            if (!p.firstChild) p.appendChild(document.createElement('br'));
            toggle.replaceWith(p);
            placeCaret(p, 0);
            emit();
          }
          return;
        }
        // Primer párrafo de una cita o un callout: sale del bloque.
        const parent = block.parentElement;
        if (parent && parent !== rootRef.current && (parent.tagName === 'BLOCKQUOTE' || parent.hasAttribute('data-callout')) && block === parent.firstElementChild) {
          e.preventDefault();
          parent.before(block);
          if (!parent.firstElementChild && !(parent.textContent ?? '').trim()) parent.remove();
          placeCaret(block, 0);
          emit();
          return;
        }
        if (/^H[1-6]$/.test(tag) || tag === 'BLOCKQUOTE' || tag === 'PRE') {
          e.preventDefault();
          if (tag === 'PRE') block.textContent = (block.textContent ?? '').replace(/\n$/, '');
          exec('formatBlock', 'p');
          emit();
          return;
        }
        if (tag === 'LI') {
          e.preventDefault();
          if (block.hasAttribute('data-task')) {
            block.removeAttribute('data-task');
            block.removeAttribute('data-checked');
          } else exec('outdent');
          emit();
          return;
        }
      }
    }
    if (e.key === 'Tab' && !mod && block?.closest('li')) {
      e.preventDefault();
      exec(e.shiftKey ? 'outdent' : 'indent');
      emit();
      return;
    }
    if (!mod || e.altKey) return;
    const key = e.key.toLowerCase();
    if (!e.shiftKey && (key === 'b' || key === 'i')) {
      e.preventDefault();
      format(key === 'b' ? 'bold' : 'italic');
    } else if (!e.shiftKey && key === 'e') {
      e.preventDefault();
      format('code');
    } else if (!e.shiftKey && key === 'u') {
      // Subrayado: se guarda como ++texto++ (lib/track-markdown.ts).
      e.preventDefault();
      format('underline');
    } else if (!e.shiftKey && key === 'k' && !caretRange()?.collapsed) {
      // Con texto elegido ⌘K hace un link (sin abrir la paleta), como en Linear.
      e.preventDefault();
      e.stopPropagation();
      format('link');
    } else if (e.shiftKey && (key === 'x' || e.code === 'KeyX')) {
      e.preventDefault();
      format('strike');
    } else if (e.shiftKey && (e.code === 'Digit7' || e.code === 'Digit8' || e.code === 'Digit9')) {
      e.preventDefault();
      applyBlock(e.code === 'Digit7' ? { kind: 'numbered' } : e.code === 'Digit8' ? { kind: 'bullet' } : { kind: 'todo', checked: false });
      emit();
    }
  }

  function onPaste(e: ClipboardEvent<HTMLDivElement>) {
    const files = Array.from(e.clipboardData?.files ?? []);
    if (onUpload && files.length) {
      e.preventDefault();
      void uploadFiles(files);
      return;
    }
    const text = e.clipboardData.getData('text/plain');
    const html = e.clipboardData.getData('text/html');
    const r = caretRange();
    e.preventDefault();
    if (currentBlock()?.closest('pre')) {
      exec('insertText', text);
      emit();
      return;
    }
    // URL sobre texto elegido → link.
    if (r && !r.collapsed && /^(https?:\/\/|mailto:)\S+$/i.test(text.trim())) {
      exec('createLink', text.trim());
      emit();
      return;
    }
    let md: string | null = null;
    if (html) {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      md = nodesToMarkdown(doc.body as unknown as RtNode);
    } else if (looksLikeMarkdown(text)) md = text;
    if (md === null || !md.includes('\n') && !/^(#|[-*+] |\d+\. |> |```)/.test(md) && md === text) {
      exec('insertText', text);
    } else {
      let out = renderEditorHtml(md);
      // Un solo párrafo: va en línea, sin partir el bloque actual.
      const single = /^<p>([\s\S]*)<\/p>$/.exec(out);
      if (single && !single[1].includes('<p>')) out = single[1];
      exec('insertHTML', out);
      upgradeChips();
    }
    emit();
  }

  // Copiar o cortar una lista: el texto plano lleva "1." y "-" (Chrome los saca); el resto, lo del navegador.
  function onCopyOrCut(e: ClipboardEvent<HTMLDivElement>, cut: boolean) {
    const sel = window.getSelection();
    if (!sel || sel.rangeCount === 0 || !rootRef.current) return;
    const range = sel.getRangeAt(0);
    if (!rootRef.current.contains(range.commonAncestorContainer)) return;
    const out = listCopyPayload(range);
    if (!out) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', out.text);
    e.clipboardData.setData('text/html', out.html);
    if (cut) {
      exec('delete');
      emit();
    }
  }

  function onDrop(e: DragEvent<HTMLDivElement>) {
    setDragOver(false);
    const files = Array.from(e.dataTransfer?.files ?? []);
    if (!onUpload || files.length === 0) return;
    e.preventDefault();
    const pos = (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(e.clientX, e.clientY);
    if (pos) {
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(pos);
    }
    void uploadFiles(files);
  }

  function onMouseDown(e: React.MouseEvent<HTMLDivElement>) {
    // Flecha del colapsable (en el margen izquierdo del título): abre o cierra.
    const title = (e.target as HTMLElement).closest('[data-toggle-title]') as HTMLElement | null;
    if (title && rootRef.current?.contains(title) && e.clientX - title.getBoundingClientRect().left < 20) {
      e.preventDefault();
      const toggle = title.parentElement as HTMLElement;
      toggle.setAttribute('data-open', toggle.getAttribute('data-open') === 'false' ? 'true' : 'false');
      return;
    }
    const li = (e.target as HTMLElement).closest('li[data-task]') as HTMLElement | null;
    if (li && rootRef.current?.contains(li)) {
      const box = li.getBoundingClientRect();
      // La casilla se dibuja en el margen izquierdo del ítem.
      if (e.clientX - box.left < 22 && e.clientY - box.top < 24) {
        e.preventDefault();
        toggleTask(li);
      }
    }
  }

  function onClick(e: React.MouseEvent<HTMLDivElement>) {
    const target = e.target as HTMLElement;
    const link = target.closest('a[href]') as HTMLAnchorElement | null;
    const chip = target.closest('.track-chip-issue') as HTMLElement | null;
    // ⌘clic (o clic en un chip de issue) abre; un clic simple en un link edita.
    if (chip && (e.metaKey || e.ctrlKey || e.detail === 1)) {
      const info = refCache.get(chip.dataset.issueRef ?? '')?.info;
      if (info && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        router.push(`/app/track/issues/${info.id}`);
      }
      return;
    }
    if (link && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      window.open(link.href, '_blank', 'noopener,noreferrer');
    }
    refreshTrigger();
  }

  const menuOpen = Boolean(trigger && options.length > 0 && menuPos);

  return (
    <div
      ref={wrapRef}
      className={`track-rte${compact ? ' is-compact' : ''}${dragOver ? ' is-drop' : ''} ${className}`.trim()}
      onBlur={(e) => {
        const next = e.relatedTarget as Node | null;
        if (next && wrapRef.current?.contains(next)) return;
        setTrigger(null);
        setStyleMenu(null);
        if (!linkInput) setToolbar(null);
        onBlur?.();
      }}
    >
      {fixedToolbar && (
        <div className="track-rte-fixedbar" role="toolbar" aria-label={te('toolbar')} data-testid="rte-fixed-toolbar">
          {(
            [
              ['bold', 'bold', 'Meta+B', () => format('bold')],
              ['italic', 'italic', 'Meta+I', () => format('italic')],
              ['underline', 'underline', 'Meta+U', () => format('underline')],
              ['strike', 'strike', 'Meta+Shift+X', () => format('strike')],
              ['slash.bullet', 'list', undefined, () => blockFromBar({ kind: 'bullet' })],
              ['slash.numbered', 'numbered', undefined, () => blockFromBar({ kind: 'numbered' })],
              ['link', 'link', 'Meta+K', () => linkFromBar()],
              ...(members.length ? ([['mention', 'user', undefined, () => mentionFromBar()]] as const) : []),
            ] as const
          ).map(([label, icon, keys, run]) => (
            <button
              key={label}
              type="button"
              className="btn btn-ghost btn-sm btn-icon"
              aria-label={te(label)}
              title={te(label)}
              aria-keyshortcuts={keys}
              data-format={label}
              onMouseDown={(e) => e.preventDefault()}
              onClick={run}
            >
              <TrackIcon name={icon} size={14} />
            </button>
          ))}
          {textStyle && (
            <span
              className="track-rte-style"
              ref={styleRef}
              onKeyDown={(e) => {
                if (e.key !== 'Escape' || !styleMenu) return;
                e.preventDefault();
                e.stopPropagation();
                setStyleMenu(null);
                rootRef.current?.focus();
              }}
            >
              {(['color', 'size', 'font'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  aria-label={te(STYLE_LABEL[kind])}
                  title={te(STYLE_LABEL[kind])}
                  aria-haspopup="menu"
                  aria-expanded={styleMenu === kind}
                  data-format={STYLE_LABEL[kind]}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => {
                    // Se guarda lo elegido en el texto: un campo del menú (el color libre) se lleva la selección.
                    const r = caretRange();
                    styleRange.current = r && !r.collapsed && rootRef.current?.contains(r.commonAncestorContainer) ? r.cloneRange() : null;
                    setStyleMenu(styleMenu === kind ? null : kind);
                  }}
                >
                  <span aria-hidden="true" className={`track-rte-glyph track-rte-glyph-${kind}`}>
                    {kind === 'color' ? 'A' : kind === 'size' ? 'Aa' : 'F'}
                  </span>
                </button>
              ))}
              {styleMenu && (
                <div className={`track-rte-stylemenu track-rte-stylemenu-${styleMenu}`} role="menu" aria-label={te(STYLE_LABEL[styleMenu])} data-testid="rte-style-menu">
                  {(styleMenu === 'color' ? [null, ...TEXT_COLORS] : styleMenu === 'size' ? (['small', null, 'large'] as const) : [null, ...TEXT_FONTS]).map((value) => (
                    <button
                      key={value ?? 'default'}
                      type="button"
                      role="menuitem"
                      className="track-rte-styleitem"
                      data-value={value ?? 'default'}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => applyTextStyle(styleMenu, value)}
                    >
                      {styleMenu === 'color' && <span aria-hidden="true" className={`track-rte-swatch${value ? ` md-color-${value}` : ''}`} />}
                      <span className={styleMenu === 'size' && value ? `md-size-${value}` : styleMenu === 'font' && value ? `md-font-${value}` : undefined}>
                        {styleMenu === 'color'
                          ? te(`colors.${value ?? 'default'}`)
                          : styleMenu === 'size'
                            ? te(`sizes.${value ?? 'normal'}`)
                            : value
                              ? TEXT_FONT_LABELS[value as keyof typeof TEXT_FONT_LABELS]
                              : te('fontDefault')}
                      </span>
                    </button>
                  ))}
                  {styleMenu === 'color' && (
                    // Un color libre: el selector del sistema o su código, y Aplicar.
                    <div className="track-rte-customcolor" data-testid="rte-custom-color">
                      <input
                        type="color"
                        className="track-rte-colorpick"
                        value={hexTextColor(customColor) ?? '#000000'}
                        onChange={(e) => setCustomColor(e.target.value)}
                        aria-label={te('customColor')}
                        title={te('customColor')}
                        data-testid="rte-color-picker"
                      />
                      <input
                        type="text"
                        className="input track-rte-colorhex"
                        value={customColor}
                        onChange={(e) => setCustomColor(e.target.value.trim())}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter') return;
                          e.preventDefault();
                          e.stopPropagation();
                          if (hexTextColor(customColor)) applyTextStyle('color', hexTextColor(customColor));
                        }}
                        maxLength={7}
                        spellCheck={false}
                        autoCapitalize="off"
                        autoCorrect="off"
                        placeholder="#1a73e8"
                        aria-label={te('colorHex')}
                        aria-invalid={!hexTextColor(customColor)}
                        data-testid="rte-color-hex"
                      />
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        disabled={!hexTextColor(customColor)}
                        onClick={() => applyTextStyle('color', hexTextColor(customColor))}
                        data-testid="rte-color-apply"
                      >
                        {te('applyColor')}
                      </button>
                    </div>
                  )}
                </div>
              )}
            </span>
          )}
          {linkInput && (
            <input
              className="input track-rte-link"
              autoFocus
              value={linkInput.value}
              placeholder={te('linkPlaceholder')}
              aria-label={te('link')}
              onChange={(e) => setLinkInput({ ...linkInput, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  e.stopPropagation();
                  applyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setLinkInput(null);
                  rootRef.current?.focus();
                }
              }}
              onBlur={() => setLinkInput(null)}
            />
          )}
        </div>
      )}
      <div
        ref={rootRef}
        className={`track-rte-content track-markdown${empty ? ' is-empty' : ''}`}
        contentEditable
        suppressContentEditableWarning
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        aria-placeholder={placeholder}
        // `placeholder` también como atributo: lo usan los tests (getByPlaceholder).
        {...({ placeholder } as Record<string, string | undefined>)}
        data-placeholder={placeholder}
        data-testid={testId}
        aria-autocomplete="list"
        aria-controls={menuOpen ? menuId : undefined}
        aria-activedescendant={menuOpen ? `${menuId}-${active}` : undefined}
        spellCheck
        onInput={onInput}
        onKeyDown={onKeyDown}
        onKeyUp={(e) => {
          if (e.key.startsWith('Arrow') && !menuOpen) refreshTrigger();
        }}
        onMouseDown={onMouseDown}
        onClick={onClick}
        onFocus={() => onFocus?.()}
        onPaste={onPaste}
        onCopy={(e) => onCopyOrCut(e, false)}
        onCut={(e) => onCopyOrCut(e, true)}
        onDragOver={(e) => {
          if (onUpload && e.dataTransfer?.types.includes('Files')) {
            e.preventDefault();
            setDragOver(true);
          }
        }}
        onDragLeave={() => setDragOver(false)}
        onDrop={onDrop}
      />
      {menuOpen && trigger && menuPos && (
        <div
          className="track-md-menu track-rte-menu"
          style={{ top: menuPos.top, left: menuPos.left }}
          id={menuId}
          role="listbox"
          aria-label={te(trigger.kind === 'mention' && !issueRefs ? 'menu.people' : `menu.${trigger.kind}`)}
          data-testid="track-md-menu"
        >
          <p className="track-md-menu-head">{te(trigger.kind === 'mention' && !issueRefs ? 'menu.people' : `menu.${trigger.kind}`)}</p>
          {options.map((o, i) => (
            <button
              key={o.key}
              id={`${menuId}-${i}`}
              type="button"
              role="option"
              aria-selected={i === active}
              data-option={o.key}
              className={`track-md-menu-item${i === active ? ' is-active' : ''}`}
              onMouseDown={(e) => e.preventDefault()}
              onMouseEnter={() => setActive(i)}
              onClick={() => o.apply()}
            >
              {o.swatch ? (
                <span className="cmdk-swatch" style={{ background: o.swatch }} aria-hidden />
              ) : o.icon ? (
                <span className="track-md-menu-icon" aria-hidden>
                  <TrackIcon name={o.icon} size={13} />
                </span>
              ) : null}
              <span className="track-md-menu-label">{o.label}</span>
              {o.meta && <span className="track-md-menu-meta">{o.meta}</span>}
            </button>
          ))}
        </div>
      )}
      {/* Con la barra fija no hay barra flotante: saldría arriba de lo elegido, o sea encima de la fija, y taparía sus botones. */}
      {!fixedToolbar && (toolbar || linkInput) && (
        <div
          className="track-rte-toolbar"
          role="toolbar"
          aria-label={te('toolbar')}
          style={toolbar ? { top: toolbar.top, left: toolbar.left } : undefined}
          data-testid="track-rte-toolbar"
        >
          {linkInput ? (
            <input
              className="input track-rte-link"
              autoFocus
              value={linkInput.value}
              placeholder={te('linkPlaceholder')}
              aria-label={te('link')}
              onChange={(e) => setLinkInput({ ...linkInput, value: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  applyLink();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setLinkInput(null);
                  rootRef.current?.focus();
                }
              }}
              onBlur={() => setLinkInput(null)}
            />
          ) : (
            (
              [
                ['bold', 'bold', 'Meta+B'],
                ['italic', 'italic', 'Meta+I'],
                ['underline', 'underline', 'Meta+U'],
                ['strike', 'strike', 'Meta+Shift+X'],
                ['code', 'code', 'Meta+E'],
                ['link', 'link', 'Meta+K'],
              ] as const
            ).map(([kind, icon, keys]) => (
              <button
                key={kind}
                type="button"
                className="btn btn-ghost btn-sm btn-icon"
                aria-label={te(kind)}
                title={te(kind)}
                aria-keyshortcuts={keys}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => format(kind)}
              >
                <TrackIcon name={icon} size={14} />
              </button>
            ))
          )}
          {!linkInput && onComment && (
            <button
              type="button"
              className="btn btn-ghost btn-sm btn-icon track-rte-comment"
              aria-label={te('comment')}
              title={te('comment')}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                const r = caretRange();
                const text = r ? r.toString() : '';
                if (!r || !text.trim()) return;
                const rect = r.getBoundingClientRect();
                setToolbar(null);
                onComment(text, rect);
              }}
              data-testid="track-rte-comment"
            >
              <TrackIcon name="comment" size={14} />
            </button>
          )}
        </div>
      )}
      {onUpload && (
        <input
          ref={fileRef}
          type="file"
          hidden
          accept="image/*,application/pdf,.txt,.csv,.zip"
          onChange={(e) => {
            const files = Array.from(e.target.files ?? []);
            e.target.value = '';
            void uploadFiles(files);
          }}
        />
      )}
      {uploadError && (
        <p className="ui-error track-md-error" role="alert">
          {uploadError}
        </p>
      )}
      {tooLong && (
        <p className="ui-error track-md-error" role="alert">
          {te('tooLong')}
        </p>
      )}
    </div>
  );
});

export default RichEditor;
