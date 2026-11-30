'use client';

/**
 * Wrapper de Excalidraw. Se carga SOLO en el cliente (next/dynamic con
 * ssr:false desde BoardEditor / BoardViewer): Excalidraw toca window al
 * importarse. Su CSS se importa acá, así viaja en el mismo chunk.
 */
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  CaptureUpdateAction,
  DiagramToCodePlugin,
  Excalidraw,
  MainMenu,
  TTDDialog,
  TTDDialogTrigger,
  convertToExcalidrawElements,
  exportToBlob,
  exportToSvg,
  getCommonBounds,
  reconcileElements,
  useHandleLibrary,
  zoomToFitBounds,
} from '@excalidraw/excalidraw';
import '@excalidraw/excalidraw/index.css';
import { isAllowedLibraryUrl, type BoardScene } from '@/lib/boards-types';
import { excalidrawLang } from '@/lib/board-view';
import { isBoardFileLink } from '@/lib/board-canvas-tools';
import { sanitizeLibraryItems, sanitizePastedElements } from '@/lib/board-paste';
import { cleanFileForBoard, dropFilteredFile, useSanitizedDrops } from './boardDropFilter';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

/** Link de una tarjeta de archivo: se baja con su nombre, sin salir de la pizarra. */
function openLink(element: unknown, event: CustomEvent) {
  const link = (element as { link?: string | null }).link;
  if (!isBoardFileLink(link)) return;
  event.preventDefault();
  const a = document.createElement('a');
  a.href = link!;
  a.rel = 'noopener';
  a.download = '';
  document.body.appendChild(a);
  a.click();
  a.remove();
}
import { useResolvedTheme } from '@/components/theme/ThemeProvider';
import { setDarkCanvas, setExportingImage, withRealColorsAsync } from './darkCanvas';

// Tipos laxos: los .d.ts de Excalidraw arrastran paquetes internos.
export interface CanvasApi {
  updateScene: (scene: { elements?: readonly unknown[]; appState?: Record<string, unknown>; collaborators?: Map<string, unknown>; captureUpdate?: unknown }) => void;
  onChange: (cb: (elements: readonly unknown[], appState: Record<string, unknown>) => void) => () => void;
  scrollToContent: (target?: unknown, opts?: { fitToContent?: boolean; fitToViewport?: boolean; viewportZoomFactor?: number; animate?: boolean }) => void;
  addFiles: (files: unknown[]) => void;
  getSceneElements: () => readonly unknown[];
  getSceneElementsIncludingDeleted: () => readonly unknown[];
  getAppState: () => Record<string, unknown>;
  getFiles: () => Record<string, unknown>;
  onScrollChange: (cb: (scrollX: number, scrollY: number, zoom: { value: number }) => void) => () => void;
  onUserFollow: (cb: (payload: { userToFollow: { socketId: string; username: string }; action: 'FOLLOW' | 'UNFOLLOW' }) => void) => () => void;
  setActiveTool: (tool: { type: string; locked?: boolean }) => void;
}

/** Puntero de esta pestaña (Excalidraw lo avisa en cada movimiento). */
export type PointerUpdate = (payload: { pointer: { x: number; y: number; tool: 'pointer' | 'laser' }; button: 'down' | 'up' }) => void;

/** Ítem propio del menú principal del lienzo (Presentar, Exportar a PDF…). */
export interface CanvasMenuItem {
  key: string;
  label: string;
  onSelect: () => void;
  shortcut?: string;
}

/**
 * Biblioteca de formas del workspace (GET/PUT /api/boards/library). Excalidraw
 * la carga al abrir, la guarda en cada cambio y, al volver del catálogo de
 * libraries.excalidraw.com con #addLibrary=<url>, instala la biblioteca elegida.
 */
const libraryAdapter = {
  async load() {
    const res = await fetch('/api/boards/library');
    if (!res.ok) return null;
    return (await res.json()) as { libraryItems: never[] };
  },
  async save({ libraryItems }: { libraryItems: readonly unknown[] }) {
    const res = await fetch('/api/boards/library', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ libraryItems }),
    });
    // El adapter tiene que fallar para que Excalidraw avise y no dé por guardado.
    if (!res.ok) throw new Error(`library_save_${res.status}`);
  },
};

export type CanvasChange = (elements: readonly unknown[], appState: Record<string, unknown>, files: Record<string, unknown>) => void;


/** Aire entre el panel de propiedades y la barra de zoom. */
const PANEL_GAP = 12;

/**
 * Excalidraw limita el panel de propiedades con la altura de la ventana, pero
 * acá el lienzo arranca debajo de la barra de la app: sin este tope el panel
 * baja hasta tapar la barra de zoom. Se mide cuando aparece o cambia de tamaño.
 */
function usePanelLimit(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    let frame = 0;
    const measure = () => {
      frame = 0;
      const root = host.querySelector<HTMLElement>('.excalidraw');
      const panel = host.querySelector<HTMLElement>('.App-menu__left');
      const zoom = host.querySelector<HTMLElement>('.App-menu_bottom');
      if (!root) return;
      if (!panel || !zoom) return root.style.removeProperty('--board-panel-max');
      const max = Math.max(120, zoom.getBoundingClientRect().top - panel.getBoundingClientRect().top - PANEL_GAP);
      root.style.setProperty('--board-panel-max', `${Math.floor(max)}px`);
    };
    const schedule = () => {
      if (!frame) frame = requestAnimationFrame(measure);
    };
    const mo = new MutationObserver(schedule);
    mo.observe(host, { childList: true, subtree: true });
    const ro = new ResizeObserver(schedule);
    ro.observe(host.parentElement ?? host);
    schedule();
    return () => {
      mo.disconnect();
      ro.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [ref]);
}

/**
 * Anclajes del tour de Board (lib/tours/board.ts) en partes de Excalidraw que
 * no aceptan props: se marcan desde el DOM, y de nuevo si Excalidraw las
 * vuelve a crear (pasar de escritorio a teléfono cambia la barra).
 */
const TOUR_ANCHORS = [
  { selector: '.App-toolbar', tour: 'board-toolbar' },
  { selector: '.layer-ui__wrapper__footer-left', tour: 'board-zoom' },
] as const;

function useTourAnchors(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    const mark = () => {
      for (const a of TOUR_ANCHORS) {
        for (const el of host.querySelectorAll<HTMLElement>(a.selector)) {
          if (el.dataset.tour !== a.tour) el.dataset.tour = a.tour;
        }
      }
    };
    const mo = new MutationObserver(mark);
    mo.observe(host, { childList: true, subtree: true });
    mark();
    return () => mo.disconnect();
  }, [ref]);
}

/** Textos del diálogo de texto a diagrama de Excalidraw (vienen en inglés fijo). */
export interface TtdTexts {
  tabAi: string;
  beta: string;
  descAi: string;
  generate: string;
  placeholderAi: string;
  viewMermaid: string;
  length: string;
  descMermaid: string;
  syntax: string;
  preview: string;
  insert: string;
  placeholderMermaid: string;
  mermaidTitle: string;
  prompt: string;
  /** "Frame tool" de "más herramientas" (sin traducir en es de Excalidraw). */
  frameTool: string;
  /** Textos de Excalidraw sin traducir en es/pt: buscar en el lienzo y la insignia de seguir. */
  findOnCanvas: string;
  noMatch: string;
  following: string;
  /** Ítem de ayuda del menú (el de Excalidraw se leía "Ayuda?" con el atajo pegado). */
  help: string;
  /** Abrir un archivo (el propio, que pasa por el filtro de lo soltado) y su confirmación. */
  openFile: string;
  openReplaceTitle: string;
  openReplaceBody: string;
  openReplaceConfirm: string;
  openCancel: string;
  openInvalid: string;
}

const TTD_SOURCE: Record<string, keyof TtdTexts> = {
  'Text to diagram': 'tabAi',
  'AI Beta': 'beta',
  Generate: 'generate',
  'View as Mermaid': 'viewMermaid',
  'Length:': 'length',
  'Mermaid Syntax': 'syntax',
  Preview: 'preview',
  Insert: 'insert',
  'Mermaid to Excalidraw': 'mermaidTitle',
  Prompt: 'prompt',
  // Traducción de Excalidraw en es: se usa la nuestra.
  Sugerencia: 'prompt',
  'Frame tool': 'frameTool',
  'Find on canvas': 'findOnCanvas',
  'No matches found...': 'noMatch',
  Following: 'following',
};

/**
 * El diálogo de texto a diagrama y Mermaid de Excalidraw tiene textos en
 * inglés fijo (no pasan por su i18n): se reemplazan en el DOM por los
 * nuestros, solo los textos exactos que conocemos.
 */
function useTranslateTtd(texts: TtdTexts | undefined) {
  useEffect(() => {
    if (!texts) return;
    let frame = 0;
    const apply = () => {
      frame = 0;
      for (const root of document.querySelectorAll<HTMLElement>(
        '.ttd-dialog, .App-toolbar .dropdown-menu, .dropdown-menu-container, .follow-mode__badge__label, .excalidraw .sidebar, .excalidraw .layer-ui__search-header',
      )) {
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walker.nextNode(); n; n = walker.nextNode()) {
          const raw = n.nodeValue ?? '';
          const key = TTD_SOURCE[raw.trim()];
          if (key && texts[key] && raw.trim() !== texts[key]) n.nodeValue = raw.replace(raw.trim(), texts[key]);
        }
        for (const desc of root.querySelectorAll<HTMLElement>('.ttd-dialog-desc')) {
          const now = desc.textContent ?? '';
          if (now.startsWith('Currently we use Mermaid')) desc.textContent = texts.descAi;
          else if (now.startsWith('Currently only')) desc.textContent = texts.descMermaid;
        }
        for (const area of root.querySelectorAll<HTMLTextAreaElement>('textarea[placeholder]')) {
          if (area.placeholder.startsWith('Describe what you want')) area.placeholder = texts.placeholderAi;
          else if (area.placeholder.startsWith('Write Mermaid')) area.placeholder = texts.placeholderMermaid;
        }
      }
    };
    const mo = new MutationObserver(() => {
      if (!frame) frame = requestAnimationFrame(apply);
    });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => {
      mo.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [texts]);
}

/**
 * Los iframes del HTML que genera la IA (srcdoc) vienen de Excalidraw con
 * allow-forms y allow-popups-to-escape-sandbox: se dejan solo con
 * allow-scripts (sin el origen de la app, sin formularios ni ventanas) y se
 * recargan para que el sandbox nuevo cuente. Los embeds web (src) no se tocan.
 */
const GENERATED_SANDBOX = 'allow-scripts';
function useLockGeneratedIframes(ref: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const host = ref.current;
    if (!host) return;
    // El HTML generado no puede llevar su iframe a otra página: cada carga que no sea la del
    // srcdoc propio (un location.href, un link) se deshace volviendo a cargar el documento.
    const state = new WeakMap<HTMLIFrameElement, { doc: string; expecting: boolean }>();
    const onLoad = (e: Event) => {
      const f = e.currentTarget as HTMLIFrameElement;
      const st = state.get(f);
      if (!st) return;
      if (st.expecting) {
        st.expecting = false;
        return;
      }
      st.expecting = true;
      f.srcdoc = st.doc;
    };
    const lock = () => {
      for (const f of host.querySelectorAll<HTMLIFrameElement>('iframe[srcdoc]')) {
        const st = state.get(f);
        if (f.getAttribute('sandbox') === GENERATED_SANDBOX && st && st.doc === f.srcdoc) continue;
        f.setAttribute('sandbox', GENERATED_SANDBOX);
        const doc = f.srcdoc;
        if (!st) f.addEventListener('load', onLoad);
        state.set(f, { doc, expecting: true });
        f.srcdoc = doc;
      }
    };
    const mo = new MutationObserver(lock);
    mo.observe(host, { childList: true, subtree: true, attributes: true, attributeFilter: ['sandbox', 'srcdoc'] });
    lock();
    return () => mo.disconnect();
  }, [ref]);
}

/**
 * Memoizado y con props estables hacia <Excalidraw>: Excalidraw compara sus
 * props (children incluidos) por referencia y, si cambian, re-renderiza todo
 * el lienzo. Así un re-render del editor (estado de guardado, presencia,
 * timers) no repinta el lienzo en medio de una interacción.
 */
export default memo(ExcalidrawCanvas);

function ExcalidrawCanvas({
  scene,
  locale,
  viewMode = false,
  library = true,
  onChange,
  onApi,
  onPointerUpdate,
  collaborating = false,
  menuItems,
  onTextToDiagram,
  onWireframeToCode,
  canOpenFile = false,
  ttdTexts,
  name,
}: {
  scene: BoardScene;
  locale: string;
  viewMode?: boolean;
  /** Biblioteca de formas del workspace (sin sesión, como el invitado, no hay). */
  library?: boolean;
  onChange?: CanvasChange;
  onApi?: (api: CanvasApi) => void;
  /** Cursor de esta pestaña, para mandarlo a los demás. */
  onPointerUpdate?: PointerUpdate;
  /** Hay tiempo real: Excalidraw muestra a los demás arriba a la derecha. */
  collaborating?: boolean;
  /** Ítems propios del menú principal (estables: el lienzo está memoizado). */
  menuItems?: CanvasMenuItem[];
  /** Texto a diagrama con IA: devuelve Mermaid o tira un Error con el mensaje para la persona. */
  onTextToDiagram?: (prompt: string) => Promise<string>;
  /** Wireframe a código con IA (frame "wireframe"). */
  onWireframeToCode?: (frame: unknown, children: readonly unknown[]) => Promise<string>;
  /** Abrir un archivo .excalidraw desde el menú (reemplaza lo que hay). */
  canOpenFile?: boolean;
  /** Textos propios para el diálogo de texto a diagrama (estables). */
  ttdTexts?: TtdTexts;
  /** Nombre de la pizarra: los archivos exportados (PNG, SVG, .excalidraw) salen con este nombre. */
  name?: string;
}) {
  // El lienzo sigue el modo de color del sitio (selector sistema/claro/oscuro).
  const theme = useResolvedTheme();
  // Antes de que Excalidraw dibuje: en oscuro, los colores se transforman en JS y los stickies quedan claros.
  setDarkCanvas(theme === 'dark');
  useEffect(() => () => setDarkCanvas(false), []);
  const [api, setApi] = useState<unknown>(null);
  // El diálogo de exportar imagen dibuja con colores reales (y su propio filtro si se pide oscuro).
  useEffect(() => {
    const a = api as CanvasApi | null;
    if (!a) return;
    const off = a.onChange((_els, appState) => setExportingImage((appState.openDialog as { name?: string } | null)?.name === 'imageExport'));
    return () => {
      off();
      setExportingImage(false);
    };
  }, [api]);
  const hostRef = useRef<HTMLDivElement>(null);
  usePanelLimit(hostRef);
  useTourAnchors(hostRef);
  useTranslateTtd(ttdTexts);
  useLockGeneratedIframes(hostRef);
  // Lo que se suelta (un PNG o SVG con escena, un .excalidraw, un .excalidrawlib, formas de una biblioteca) pasa por
  // el mismo filtro que lo pegado antes de que lo cargue Excalidraw (boardDropFilter.ts).
  useSanitizedDrops(hostRef);
  // La biblioteca solo en el editor con sesión (la vista pública y el invitado no la tienen).
  const withLibrary = library && !viewMode;
  useHandleLibrary({
    excalidrawAPI: (withLibrary ? api : null) as never,
    adapter: libraryAdapter as never,
    validateLibraryUrl: isAllowedLibraryUrl,
  });
  const [returnUrl, setReturnUrl] = useState<string | undefined>(undefined);
  useEffect(() => {
    // Al instalar desde el catálogo se vuelve a esta misma pizarra.
    setReturnUrl(`${window.location.origin}${window.location.pathname}`);
  }, []);
  const uiOptions = useMemo(
    () => ({
      canvasActions: {
        // El "Abrir" de Excalidraw (y su ⌘O) no pasa por el filtro de lo soltado: va el propio (openFile).
        loadScene: false,
        saveToActiveFile: false,
        toggleTheme: false,
        export: viewMode ? (false as const) : { saveFileToDisk: true },
      },
    }),
    [viewMode],
  );
  // Los callbacks leen la última versión de las props por ref: identidad estable.
  // Se asignan en el render (no en un efecto): Excalidraw llama a onChange en su
  // propio commit, antes que los efectos de este componente.
  const onChangeRef = useRef(onChange);
  const onApiRef = useRef(onApi);
  onChangeRef.current = onChange;
  onApiRef.current = onApi;
  const hasOnChange = Boolean(onChange);
  const handleChange = useCallback(
    (els: readonly unknown[], appState: unknown, files: unknown) =>
      onChangeRef.current?.(els, appState as Record<string, unknown>, files as Record<string, unknown>),
    [],
  );
  const pointerRef = useRef(onPointerUpdate);
  pointerRef.current = onPointerUpdate;
  const hasPointer = Boolean(onPointerUpdate);
  const handlePointer = useCallback(
    (payload: { pointer: { x: number; y: number; tool: 'pointer' | 'laser' }; button: 'down' | 'up' }) =>
      pointerRef.current?.({ pointer: payload.pointer, button: payload.button }),
    [],
  );
  const ttdRef = useRef(onTextToDiagram);
  ttdRef.current = onTextToDiagram;
  const codeRef = useRef(onWireframeToCode);
  codeRef.current = onWireframeToCode;
  const hasAi = Boolean(onTextToDiagram) && !viewMode;
  const onTextSubmit = useCallback(async (input: string) => {
    try {
      const mermaid = await ttdRef.current!(input);
      return { generatedResponse: mermaid };
    } catch (err) {
      return { error: err instanceof Error ? err : new Error(String(err)) };
    }
  }, []);
  const generateCode = useCallback(
    async ({ frame, children }: { frame: unknown; children: readonly unknown[] }) => ({ html: await codeRef.current!(frame, children) }),
    [],
  );
  // Lo pegado como elementos (de otra pizarra o un JSON armado a mano) entra sin iframes, embebidos ni links que no
  // sean http(s) (lib/board-paste.ts). Excalidraw sigue con el pegado usando estos mismos datos.
  const handlePaste = useCallback((data: { elements?: readonly unknown[] | null }) => {
    if (data.elements?.length) data.elements = sanitizePastedElements(data.elements);
    return true;
  }, []);

  // La biblioteca de formas (de todo el workspace) solo guarda formas filtradas como lo pegado: si entra algo que no
  // (del catálogo, de un .excalidrawlib, de una biblioteca vieja), se reemplaza por lo filtrado. El servidor filtra igual.
  const apiRef = useRef<unknown>(null);
  apiRef.current = api;
  const handleLibraryChange = useCallback((items: readonly unknown[]) => {
    const clean = sanitizeLibraryItems(items);
    if (clean === items) return;
    const a = apiRef.current as { updateLibrary?: (opts: { libraryItems: readonly unknown[]; merge: boolean }) => Promise<unknown> } | null;
    void a?.updateLibrary?.({ libraryItems: clean, merge: false }).catch(() => undefined);
  }, []);

  // Abrir un archivo: el propio, no el de Excalidraw. El archivo pasa por el mismo filtro que lo soltado; una escena
  // reemplaza la pizarra (con confirmación si no está vacía) y una biblioteca se suma. Lo filtrado se le entrega a
  // Excalidraw como un drop en el centro del lienzo, así lo carga igual que siempre.
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [pendingOpen, setPendingOpen] = useState<File | null>(null);
  const textsRef = useRef(ttdTexts);
  textsRef.current = ttdTexts;
  const canOpen = !viewMode && canOpenFile;
  const openFile = useCallback(() => fileInputRef.current?.click(), []);
  const deliverOpened = useCallback((file: File) => {
    const host = hostRef.current;
    const target = host?.querySelector('.excalidraw canvas.interactive') ?? host?.querySelector('.excalidraw-container');
    if (!target) return;
    const r = target.getBoundingClientRect();
    const data = new DataTransfer();
    data.items.add(file);
    dropFilteredFile(target, data, r.left + r.width / 2, r.top + r.height / 2);
  }, []);
  const onOpenPicked = useCallback(
    async (e: ChangeEvent<HTMLInputElement>) => {
      const picked = e.target.files?.[0];
      e.target.value = '';
      if (!picked) return;
      const a = apiRef.current as (CanvasApi & { getSceneElements?: () => readonly unknown[] }) | null;
      const { file, kind } = await cleanFileForBoard(picked).catch(() => ({ file: null, kind: 'other' as const }));
      if (!file || kind === 'other') {
        a?.updateScene({ appState: { errorMessage: textsRef.current?.openInvalid ?? 'This file could not be opened.' } });
        return;
      }
      if (kind === 'scene' && (a?.getSceneElements?.() ?? []).length > 0) {
        setPendingOpen(file);
        return;
      }
      deliverOpened(file);
    },
    [deliverOpened],
  );
  // ⌘O (Mac) / Ctrl+O con la pizarra abierta: el propio "Abrir" (sin esto, el navegador abriría su diálogo de
  // archivo). No mientras se escribe (un texto, un sticky, el buscador, un campo de la página) ni con la confirmación
  // abierta.
  const pendingOpenRef = useRef<File | null>(null);
  pendingOpenRef.current = pendingOpen;
  useEffect(() => {
    if (!canOpen) return;
    const mac = isMacLike();
    const onKey = (e: KeyboardEvent) => {
      if (!(mac ? e.metaKey && !e.ctrlKey : e.ctrlKey && !e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== 'o') return;
      if (pendingOpenRef.current) return;
      const active = document.activeElement;
      const host = hostRef.current;
      if (!host || (active && active !== document.body && !host.contains(active))) return;
      if (active instanceof HTMLElement && (active.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(active.tagName))) return;
      e.preventDefault();
      e.stopPropagation();
      openFile();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [canOpen, openFile]);

  const handleApi = useCallback((instance: unknown) => {
    setApi(instance);
    onApiRef.current?.(instance as CanvasApi);
  }, []);
  const initialData = useMemo(
    () => ({
      elements: scene.elements as never,
      // Guías de alineación al mover (snap a objetos) prendidas de entrada, como en Miro.
      appState: { objectsSnapModeEnabled: true, ...scene.appState, collaborators: undefined } as never,
      files: scene.files as never,
      scrollToContent: true,
    }),
    [scene],
  );
  /*
   * Menú propio: los ítems útiles del default, sin el grupo "Excalidraw links"
   * (GitHub, X, Discord), que sacaba a la gente a las redes de Excalidraw.
   */
  const menu = useMemo(
    () => (
      <MainMenu>
        {!viewMode && <MainMenu.DefaultItems.Export />}
        <MainMenu.DefaultItems.SaveAsImage />
        <MainMenu.DefaultItems.SearchMenu />
        <MainMenu.Item
          onSelect={() => (api as CanvasApi | null)?.updateScene({ appState: { openDialog: { name: 'help' } } })}
          shortcut="?"
          data-testid="board-menu-help"
        >
          {ttdTexts?.help ?? 'Help'}
        </MainMenu.Item>
        <MainMenu.DefaultItems.ClearCanvas />
        {!viewMode && <MainMenu.Separator />}
        <MainMenu.DefaultItems.ChangeCanvasBackground />
        {menuItems && menuItems.length > 0 && <MainMenu.Separator />}
        {hasAi && (
          <MainMenu.Item
            onSelect={() => (api as CanvasApi | null)?.updateScene({ appState: { openDialog: { name: 'ttd', tab: 'text-to-diagram' } } })}
            data-testid="board-menu-ttd"
          >
            {ttdTexts?.tabAi ?? 'Text to diagram'}
          </MainMenu.Item>
        )}
        {menuItems?.map((item) => (
          <MainMenu.Item key={item.key} onSelect={item.onSelect} shortcut={item.shortcut} data-testid={`board-menu-${item.key}`}>
            {item.label}
          </MainMenu.Item>
        ))}
        {canOpen && (
          <MainMenu.Item onSelect={openFile} shortcut={isMacLike() ? '⌘O' : 'Ctrl+O'} data-testid="board-menu-open">
            {ttdTexts?.openFile ?? 'Open'}
          </MainMenu.Item>
        )}
      </MainMenu>
    ),
    [viewMode, menuItems, canOpen, openFile, hasAi, ttdTexts, api],
  );
  return (
    // display: contents: no cambia el layout; solo sirve para medir el panel.
    <div ref={hostRef} className="board-excalidraw" data-lang={excalidrawLang(locale)}>
      <Excalidraw
        theme={theme}
        initialData={initialData}
        langCode={excalidrawLang(locale)}
        viewModeEnabled={viewMode}
        excalidrawAPI={handleApi}
        libraryReturnUrl={withLibrary ? returnUrl : undefined}
        onChange={hasOnChange ? handleChange : undefined}
        onPointerUpdate={hasPointer ? handlePointer : undefined}
        isCollaborating={collaborating}
        autoFocus={!viewMode}
        name={name}
        onLinkOpen={openLink as never}
        onPaste={handlePaste as never}
        onLibraryChange={handleLibraryChange as never}
        aiEnabled={hasAi}
        UIOptions={uiOptions}
      >
        {menu}
        {hasAi && <TTDDialog onTextSubmit={onTextSubmit} />}
        {hasAi && <TTDDialogTrigger>{ttdTexts?.tabAi}</TTDDialogTrigger>}
        {hasAi && onWireframeToCode && <DiagramToCodePlugin generate={generateCode as never} />}
      </Excalidraw>
      {canOpen && (
        <input
          ref={fileInputRef}
          type="file"
          accept=".excalidraw,.excalidrawlib,.json,image/png,image/svg+xml"
          hidden
          data-testid="board-open-input"
          onChange={(e) => void onOpenPicked(e)}
        />
      )}
      <ConfirmDialog
        open={pendingOpen !== null}
        title={ttdTexts?.openReplaceTitle ?? 'Replace this board?'}
        body={ttdTexts?.openReplaceBody}
        confirmLabel={ttdTexts?.openReplaceConfirm ?? 'Replace'}
        cancelLabel={ttdTexts?.openCancel ?? 'Cancel'}
        danger
        onConfirm={() => {
          const file = pendingOpen;
          setPendingOpen(null);
          if (file) deliverOpened(file);
        }}
        onCancel={() => setPendingOpen(null)}
      />
    </div>
  );
}

/** Mac (o iPad): el atajo se muestra con ⌘. */
function isMacLike(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** Merge por elemento de Excalidraw (versión mayor gana; empate por versionNonce). */
export function reconcile(local: readonly unknown[], remote: readonly unknown[], appState: Record<string, unknown>): unknown[] {
  return reconcileElements(local as never, remote as never, appState as never) as unknown[];
}

/**
 * Carga las letras de los stickies y tablas antes de armar elementos: Excalidraw
 * corta el texto en líneas midiendo con la letra cargada, y en una pizarra
 * vacía todavía no lo está (el texto quedaba más ancho que el sticky).
 */
export async function ensureFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  await Promise.all([document.fonts.load('18px Excalifont'), document.fonts.load('16px Nunito')]).catch(() => undefined);
}

/** Elementos de Excalidraw a partir de esqueletos (stickies con su texto ligado). */
export function skeletonsToElements(skeletons: Array<Record<string, unknown>>): unknown[] {
  return convertToExcalidrawElements(skeletons as never) as unknown[];
}

/** Opción de updateScene para que el cambio entre al deshacer/rehacer. */
export const UNDOABLE = CaptureUpdateAction.IMMEDIATELY;
/** Cambios de otra persona: no entran al deshacer de esta pestaña. */
export const REMOTE = CaptureUpdateAction.NEVER;

/** Lleva la vista a `bounds` ([x1, y1, x2, y2] de la escena), como "seguir" a alguien. */
export function fitBounds(api: CanvasApi, bounds: [number, number, number, number]) {
  const { appState } = zoomToFitBounds({ bounds: bounds as never, appState: api.getAppState() as never, fitToViewport: true, viewportZoomFactor: 1 });
  const next = appState as unknown as { scrollX: number; scrollY: number; zoom: { value: number } };
  api.updateScene({ appState: { scrollX: next.scrollX, scrollY: next.scrollY, zoom: next.zoom }, captureUpdate: REMOTE });
}

/**
 * Todo el contenido en la vista con un margen, sin agrandar más que `maxZoom`
 * (una pizarra con dos stickies no abre al 250 %). Sin animación.
 */
export function fitContent(api: CanvasApi, maxZoom = 1) {
  const els = (api.getSceneElements() as Array<{ isDeleted?: boolean }>).filter((e) => !e.isDeleted);
  if (!els.length) return;
  const [x1, y1, x2, y2] = getCommonBounds(els as never) as unknown as [number, number, number, number];
  const s = api.getAppState() as { width: number; height: number };
  const width = Number(s.width) || 1200;
  const height = Number(s.height) || 800;
  // El área libre: sin la barra de herramientas de arriba, la de zoom de abajo y, en pantallas
  // anchas, el panel de propiedades que Excalidraw abre a la izquierda al elegir algo.
  const inset = { top: 90, bottom: 70, left: width > 900 ? 240 : 16, right: width > 900 ? 24 : 16 };
  const areaW = Math.max(200, width - inset.left - inset.right);
  const areaH = Math.max(200, height - inset.top - inset.bottom);
  const fit = Math.min((areaW * 0.94) / Math.max(1, x2 - x1), (areaH * 0.94) / Math.max(1, y2 - y1));
  const zoom = Math.max(0.1, Math.min(maxZoom, fit));
  const cx = inset.left + areaW / 2;
  const cy = inset.top + areaH / 2;
  api.updateScene({
    appState: { zoom: { value: zoom }, scrollX: cx / zoom - (x1 + x2) / 2, scrollY: cy / zoom - (y1 + y2) / 2 },
    captureUpdate: REMOTE,
  });
}

/** JPEG de un frame (con todo lo que tiene adentro), para el PDF de slides. */
export async function exportFrameJpeg(api: CanvasApi, frame: unknown, maxSide = 2000): Promise<Uint8Array> {
  const elements = api.getSceneElements();
  const appState = api.getAppState();
  const blob = await withRealColorsAsync<Blob>(() => exportToBlob({
    elements: elements as never,
    appState: { exportBackground: true, viewBackgroundColor: (appState.viewBackgroundColor as string) ?? '#ffffff', exportWithDarkMode: false } as never,
    files: api.getFiles() as never,
    exportingFrame: frame as never,
    maxWidthOrHeight: maxSide,
    mimeType: 'image/jpeg',
    quality: 0.9,
    exportPadding: 0,
  }));
  return new Uint8Array(await blob.arrayBuffer());
}

/** PNG de un frame en data URL (lo que ve la IA en wireframe a código). */
export async function exportFramePngDataUrl(api: CanvasApi, frame: unknown, maxSide = 1200): Promise<string> {
  const blob = await withRealColorsAsync<Blob>(() =>
    exportToBlob({
      elements: api.getSceneElements() as never,
      appState: { exportBackground: true, viewBackgroundColor: '#ffffff', exportWithDarkMode: false } as never,
      files: api.getFiles() as never,
      exportingFrame: frame as never,
      maxWidthOrHeight: maxSide,
      mimeType: 'image/png',
    }),
  );
  return await new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
}

/** Tope de la miniatura (el servidor no guarda más de 150 KB). */
const THUMB_MAX_CHARS = 140_000;
/** Letra de las miniaturas: la del sistema (una <img> con SVG no carga las letras de la página). */
const THUMB_FONT = 'system-ui, -apple-system, Segoe UI, Roboto, sans-serif';

/**
 * Miniatura SVG de la escena (sin imágenes, para que sea chica). En pizarras
 * grandes se simplifica hasta que entre: primero sin trazo a mano, después sin
 * textos y al final solo las formas más grandes. Si igual no entra, null.
 */
export async function sceneThumbnail(elements: readonly unknown[], viewBackgroundColor: string): Promise<string | null> {
  type Thumb = { isDeleted?: boolean; type?: string; containerId?: string | null; width?: number; height?: number; roughness?: number };
  const live = (elements as Thumb[]).filter((e) => !e.isDeleted && e.type !== 'image');
  if (!live.length) return null;
  const smooth = live.map((e) => ({ ...e, roughness: 0 }));
  const shapes = smooth.filter((e) => e.type !== 'text');
  const biggest = [...shapes].sort((a, b) => (b.width ?? 0) * (b.height ?? 0) - (a.width ?? 0) * (a.height ?? 0)).slice(0, 400);
  for (const attempt of [live, smooth, shapes, biggest]) {
    if (!attempt.length) continue;
    try {
      const svg = await exportToSvg({
        elements: attempt as never,
        appState: { exportBackground: false, viewBackgroundColor, exportEmbedScene: false } as never,
        files: null,
        exportPadding: 16,
        skipInliningFonts: true,
      });
      svg.removeAttribute('width');
      svg.removeAttribute('height');
      const out = svg.outerHTML.replace(/font-family="[^"]*"/g, `font-family="${THUMB_FONT}"`);
      if (out.length <= THUMB_MAX_CHARS) return out;
    } catch {
      return null;
    }
  }
  return null;
}
