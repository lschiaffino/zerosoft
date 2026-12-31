'use client';

import { memo, useContext, forwardRef, useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { DocsTodoAccessory } from './DocsTodoAccessory';
import MermaidDiagram from '../MermaidDiagram';
import { isMermaidLang } from '@/lib/mermaid-safe';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import type { DocsBlock, DocsBlockType, DocsButtonConfig } from '@/lib/docs-types';
import type { TocEntry } from '@/lib/docs-toc';
import {
  escapeHtml,
  htmlToFlatText,
  insertHtmlAtSelection,
  sanitizeHtml,
  serializeEditable,
} from '@/lib/docs-richtext';
import { isPageLinkId, pageLinkHref, type PageLinkSource } from '@/lib/docs-page-links';
import { isFileBlockType, pasteTakesFiles } from '@/lib/docs-files';
import { htmlToBlocks, shouldSplitPaste } from '@/lib/docs-paste';
import { looksLikeMarkdown, markdownToBlocks, plainTextToBlocks } from '@/lib/docs-import';
import { isToggleBlock, numberedMarker } from '@/lib/docs-blocks';
import { pastedUrl } from '@/lib/docs-embeds';
import DocsGlyph from './DocsGlyphs';
import EmojiPicker from './EmojiPicker';
import DocsDatabaseBlock, { type DbHooks } from './DocsDatabaseBlock';
import { DocsBoardPicker, DocsBoardPreview } from './DocsBoardEmbed';
import { DocsDesignPicker, DocsDesignPreview } from './DocsDesignEmbed';
import DocsMediaBlock from './DocsMediaBlock';
import DocsTableBlock from './DocsTableBlock';
import DocsLinkBlock from './DocsLinkBlocks';
import { BreadcrumbBlock, ButtonBlock, EquationBlock, SubpageBlock, TocBlock } from './DocsAdvancedBlocks';
import { renderInlineTex } from './inlineTex';
import DocsMeetingBlock from './DocsMeetingBlock';
import { clearCodeHighlights, paintCodeHighlights } from './codeHighlights';

/** Sugerencias del campo de lenguaje del bloque de código (se puede escribir cualquier otro). */
const CODE_LANGUAGES = ['Plain text', 'Bash', 'C', 'C#', 'C++', 'CSS', 'Dart', 'Diff', 'Docker', 'Go', 'GraphQL', 'HTML', 'Java', 'JavaScript', 'JSON', 'Kotlin', 'Markdown', 'Mermaid', 'PHP', 'Python', 'R', 'Ruby', 'Rust', 'Scala', 'Shell', 'SQL', 'Swift', 'TypeScript', 'YAML'];

interface DocsBlockEditorProps {
  /** Solo lectura (página bloqueada o permiso de comentar): se selecciona para comentar, no se escribe. */
  readOnly?: boolean;
  block: DocsBlock;
  index: number;
  listIndex?: number;
  /** Nivel dentro de la lista (lib/docs-blocks.ts listDepths): elige la viñeta y el formato del número. */
  listDepth?: number;
  onChange: (index: number, patch: Partial<DocsBlock>) => void;
  onKeyDown: (index: number, e: React.KeyboardEvent<HTMLElement>) => void;
  onFocus: (index: number) => void;
  focused: boolean;
  /** URL (con chequeo de acceso) del archivo de un bloque image/file. */
  fileHref?: (blockId: string, opts?: { download?: boolean }) => string;
  /** Links [[ que no son páginas de Docs (Notes): href y cómo abrirlos. */
  pageLinks?: Pick<PageLinkSource, 'href' | 'open' | 'rows'>;
  /** Tablas: `[[` en una celda linkea una página de Docs (solo en páginas de Docs). */
  cellPageLinks?: boolean;
  /** `@` en las celdas de una tabla: el id de la página donde se menciona (sin esto, no hay menciones). */
  cellMentionPage?: string;
  /** Pegar archivos (captura de pantalla, archivo copiado): los sube el editor. */
  onPasteFiles?: (index: number, files: File[]) => void;
  /** Reemplazar el archivo de una imagen, video, audio, PDF o archivo. */
  onReplaceFile?: (blockId: string) => void;
  /** Pegado con estructura (varios párrafos, listas, Markdown): el editor lo parte en bloques. */
  onPasteBlocks?: (index: number, blocks: DocsBlock[]) => void;
  /** Bases de datos: abrir una fila como página, miembros (persona), página abierta y bases vecinas. */
  database?: DbHooks;
  /** Títulos de la página (bloque índice). */
  toc?: TocEntry[];
  /** Ruta de la página (bloque breadcrumb). */
  trail?: Array<{ id: string; title: string; icon: string | null }>;
  /** Bloque subpágina: la página hija (título e ícono actuales) y cómo abrirla. */
  subpage?: { id: string; title: string; icon: string | null } | null;
  onOpenSubpage?: (id: string) => void;
  /** Bloque subpágina en una página editable: la página donde está (la fila se puede arrastrar a otra página abierta). */
  subpageDragFrom?: string;
  /** Clic en un bloque botón. */
  onRunButton?: (index: number, button: DocsButtonConfig) => void;
  /** Borra el bloque (con deshacer); lo usa el botón "Eliminar" de la configuración del bloque botón. */
  onDeleteBlock?: (index: number) => void;
  /** Clic en una ecuación en línea: offset plano donde empieza y su LaTeX. */
  onInlineEquation?: (index: number, start: number, tex: string) => void;
  /** Se pegó un link solo (queda como link; el editor ofrece bookmark o embed). */
  onPasteUrl?: (index: number, url: string) => void;
  /** Se pegó un bloque sincronizado ("Copiar y sincronizar" en otra página). */
  onPasteSynced?: (index: number, syncedId: string) => void;
}

/** HTML pegado sin estructura semántica (VS Code, terminales): manda el texto plano. */
const SEMANTIC_HTML_RE = /<(h[1-6]|ul|ol|li|blockquote|pre|table|hr)\b/i;
/** Lista de Word de escritorio (párrafos con mso-list): su texto plano ("1.\tUno") parece Markdown, pero manda el HTML. */
const OFFICE_LIST_RE = /mso-list\s*:\s*l\d+\s+level\d/i;

/**
 * Bloques de un pegado, si el contenido tiene estructura; null si es un
 * pegado en línea (un solo párrafo de texto). Todo pasa por el saneado del editor.
 */
export function pastedBlocks(html: string, text: string, into: DocsBlockType): DocsBlock[] | null {
  // Texto plano en un ítem de lista: cada línea sigue la lista (con tabs, anidada), como en Notion.
  const as = into === 'bulleted_list_item' || into === 'numbered_list_item' || into === 'todo' ? into : undefined;
  const textBlocks = (): DocsBlock[] | null => {
    if (!/\n/.test(text.trim())) return null;
    return looksLikeMarkdown(text) ? markdownToBlocks(text, { sanitize: sanitizeHtml }) : plainTextToBlocks(text.replace(/^\n+|\s+$/g, ''), undefined, { as });
  };
  if (html && (SEMANTIC_HTML_RE.test(html) || OFFICE_LIST_RE.test(html))) {
    const blocks = htmlToBlocks(html, { sanitize: sanitizeHtml });
    return shouldSplitPaste(blocks) ? blocks : null;
  }
  // Markdown copiado de un editor de código o de un chat: viene como texto
  // (o con un HTML de spans sin estructura).
  if (text && looksLikeMarkdown(text)) {
    const blocks = textBlocks();
    if (blocks && shouldSplitPaste(blocks)) return blocks;
  }
  if (html) {
    const blocks = htmlToBlocks(html, { sanitize: sanitizeHtml });
    return shouldSplitPaste(blocks) ? blocks : null;
  }
  const blocks = textBlocks();
  return blocks && shouldSplitPaste(blocks) ? blocks : null;
}

const DocsBlockEditor = forwardRef<HTMLDivElement, DocsBlockEditorProps>(
  ({ readOnly = false, block, index, listIndex, listDepth = 0, onChange, onKeyDown, onFocus, focused, fileHref, pageLinks, cellPageLinks, cellMentionPage, onPasteFiles, onReplaceFile, onPasteBlocks, database, toc, trail, subpage, onOpenSubpage, subpageDragFrom, onRunButton, onDeleteBlock, onInlineEquation, onPasteUrl, onPasteSynced }, ref) => {
    const t = useTranslations('docs');
    const locale = useLocale();
    const router = useRouter();
    const innerRef = useRef<HTMLDivElement | null>(null);
    const linkHref = pageLinks?.href ?? pageLinkHref;
    // Primer render con el contenido ya en el HTML (también en el servidor):
    // antes el bloque llegaba vacío y crecía al hidratar (CLS). El valor queda
    // fijo mientras se tipea para que React no reescriba innerHTML (movería el
    // caret); los cambios los sincroniza el efecto de abajo. Se renueva solo si
    // cambia el tipo, por si el nodo editable se vuelve a montar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    const initialHtml = useMemo(() => ({ __html: block.content }), [block.id, block.type]);

    const renderPlaceholder = (type: DocsBlockType): string => {
      switch (type) {
        case 'heading':
          return t('editor.headingPlaceholder');
        case 'quote':
          return t('editor.quotePlaceholder');
        case 'toggle':
          return t('editor.togglePlaceholder');
        case 'callout':
          return t('editor.calloutPlaceholder');
        case 'code':
          return '// code';
        default:
          return t('editor.placeholder');
      }
    };

    // Código: colores de sintaxis pintados sobre el texto (sin tocar el DOM editable). Va después del
    // efecto que sincroniza el contenido, y se repinta con cada cambio del texto o del lenguaje.
    const isCode = block.type === 'code';
    useEffect(() => {
      const el = innerRef.current;
      if (!isCode || !el) return;
      paintCodeHighlights(el, block.language);
      return () => clearCodeHighlights(el);
    }, [isCode, block.content, block.language]);

    useLayoutEffect(() => {
      const el = innerRef.current;
      if (!el) return;
      // Sync anti-clobber: solo reescribe el DOM cuando el contenido cambió por
      // fuera del tipeo (split/merge/markdown/formato). Se compara el DOM
      // serializado al subset HTML-lite con el modelo: mientras se escribe ya
      // coincide y no se toca ni el DOM ni el caret.
      // useLayoutEffect: corre antes que el efecto de foco del padre, así el
      // caret/selección pendiente se aplica sobre el DOM ya actualizado.
      if (serializeEditable(el) !== block.content) {
        el.innerHTML = block.content;
      }
      // Un '\n' final no renderiza una línea vacía visible en contentEditable
      // (y el browser arrastra el caret antes del '\n'): se agrega un <br>
      // centinela. El serializador ignora los <br data-sentinel>, así que el
      // modelo sigue limpio.
      const needBr = block.content.endsWith('\n');
      const lastEl = el.lastElementChild;
      const hasBr = lastEl?.tagName === 'BR';
      if (needBr && !hasBr) {
        const br = document.createElement('br');
        br.setAttribute('data-sentinel', '');
        el.appendChild(br);
      } else if (!needBr && hasBr) {
        lastEl.remove();
      }
      // Links a página: atómicos como en Notion (el caret no entra, Backspace
      // los borra enteros) y con el href del locale actual. El serializador
      // ignora estos atributos (rehace el href desde data-page).
      el.querySelectorAll<HTMLAnchorElement>('a[data-page]').forEach((a) => {
        const id = a.getAttribute('data-page') ?? '';
        if (!isPageLinkId(id)) return;
        a.contentEditable = 'false';
        const row = a.getAttribute('data-row');
        a.href = `/${locale}${row && (!pageLinks || pageLinks.rows) ? pageLinkHref(id, row) : linkHref(id)}`;
      });
      // Menciones de fecha y ecuaciones en línea: atómicas como los links a
      // página. La ecuación se dibuja en un shadow root (el texto del span
      // sigue siendo el LaTeX: los offsets del modelo no cambian).
      el.querySelectorAll<HTMLElement>('span[data-date]').forEach((span) => {
        span.contentEditable = 'false';
        span.classList.add('docs-date-mention');
        span.classList.toggle('has-reminder', span.hasAttribute('data-remind'));
      });
      el.querySelectorAll<HTMLElement>('span[data-tex]').forEach((span) => {
        span.contentEditable = 'false';
        span.classList.add('docs-inline-eq');
        renderInlineTex(span, span.getAttribute('data-tex') ?? '');
      });
    }, [block.id, block.content, locale, linkHref, pageLinks]);

    /**
     * Click en un link: el de página navega (Cmd/Ctrl+click: pestaña nueva);
     * un link externo se abre solo con Cmd/Ctrl+click (el click simple edita).
     */
    const onLinkClick = (e: React.MouseEvent<HTMLDivElement>) => {
      const eq = (e.target as Element).closest?.('span[data-tex]');
      if (eq && e.currentTarget.contains(eq) && onInlineEquation) {
        e.preventDefault();
        // Offset plano del span: el texto que hay antes adentro del bloque.
        const range = document.createRange();
        range.setStart(e.currentTarget, 0);
        range.setEndBefore(eq);
        onInlineEquation(index, range.toString().length, eq.getAttribute('data-tex') ?? '');
        return;
      }
      const a = (e.target as Element).closest?.('a');
      if (!a || !e.currentTarget.contains(a)) return;
      const page = a.getAttribute('data-page');
      const modifier = e.metaKey || e.ctrlKey;
      if (page !== null && isPageLinkId(page)) {
        e.preventDefault();
        // Link a una fila de una base (solo Docs): abre la fila como página.
        const row = pageLinks && !pageLinks.rows ? null : a.getAttribute('data-row');
        const href = row ? pageLinkHref(page, row) : linkHref(page);
        if (modifier) window.open(`/${locale}${href}`, '_blank', 'noopener');
        else if (pageLinks?.open) pageLinks.open(page);
        else router.push(href);
        return;
      }
      if (modifier) {
        const href = a.getAttribute('href');
        if (!href) return;
        e.preventDefault();
        window.open(href, '_blank', 'noopener,noreferrer');
      }
    };

    if (block.type === 'divider') {
      return <hr className="docs-divider" data-index={index} />;
    }

    const setCardRef = (node: HTMLDivElement | null) => {
      if (typeof ref === 'function') ref(node);
      else if (ref) ref.current = node;
    };

    if (isFileBlockType(block.type)) {
      // Bloque atómico: se enfoca entero (Tab/flechas/click). Enter crea un
      // párrafo abajo y Backspace/Supr lo borra (lo maneja el editor). Todo
      // pasa por la ruta con permisos (lo recién subido se ve desde el
      // archivo local hasta que la página se guarda).
      return (
        <DocsMediaBlock
          ref={setCardRef}
          block={block}
          index={index}
          focused={focused}
          fileHref={fileHref}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onReplace={onReplaceFile}
        />
      );
    }

    if (block.type === 'bookmark' || block.type === 'embed') {
      return <DocsLinkBlock ref={setCardRef} block={block} index={index} focused={focused} onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} />;
    }

    if (block.type === 'equation') {
      return <EquationBlock ref={setCardRef} block={block} index={index} focused={focused} onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} />;
    }

    if (block.type === 'toc') {
      return <TocBlock ref={setCardRef} block={block} index={index} focused={focused} onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} toc={toc ?? []} />;
    }

    if (block.type === 'meeting') {
      return (
        <DocsMeetingBlock
          ref={setCardRef}
          block={block}
          index={index}
          focused={focused}
          pageId={database?.pageId ?? null}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
        />
      );
    }

    if (block.type === 'subpage') {
      return <SubpageBlock ref={setCardRef} block={block} index={index} focused={focused} onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} page={subpage} onOpen={onOpenSubpage} dragFrom={subpageDragFrom} />;
    }

    if (block.type === 'breadcrumb') {
      return <BreadcrumbBlock ref={setCardRef} block={block} index={index} focused={focused} onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} trail={trail ?? []} />;
    }

    if (block.type === 'button') {
      return (
        <ButtonBlock
          ref={setCardRef}
          block={block}
          index={index}
          focused={focused}
          onChange={onChange}
          onKeyDown={onKeyDown}
          onFocus={onFocus}
          onRun={(i, b) => onRunButton?.(i, b)}
          onDelete={onDeleteBlock}
        />
      );
    }

    // Columnas y bloques sincronizados son contenedores: los dibuja el editor.
    if (block.type === 'columns' || block.type === 'column' || block.type === 'synced') return null;

    if (block.type === 'board') {
      // Pizarra embebida: bloque atómico como imagen/archivo. Sin pizarra
      // elegida muestra el buscador; con pizarra, la vista previa en vivo.
      return (
        <div
          ref={(node) => {
            if (typeof ref === 'function') ref(node);
            else if (ref) ref.current = node;
          }}
          className={`docs-block docs-board-block${focused ? ' focused' : ''}`}
          data-index={index}
          data-testid="docs-board-block"
          tabIndex={0}
          role="group"
          aria-label={t('editor.board.label')}
          onKeyDown={(e) => onKeyDown(index, e)}
          onFocus={(e) => {
            if (e.target === e.currentTarget) onFocus(index);
          }}
        >
          {block.board_id ? (
            <DocsBoardPreview boardId={block.board_id} onChange={() => onChange(index, { board_id: undefined })} />
          ) : (
            <DocsBoardPicker autoFocus={focused} onPick={(id) => onChange(index, { board_id: id })} />
          )}
        </div>
      );
    }

    if (block.type === 'design') {
      // Diseño de Design: como la pizarra, buscador o vista previa en vivo.
      return (
        <div
          ref={(node) => {
            if (typeof ref === 'function') ref(node);
            else if (ref) ref.current = node;
          }}
          className={`docs-block docs-board-block${focused ? ' focused' : ''}`}
          data-index={index}
          data-testid="docs-design-block"
          tabIndex={0}
          role="group"
          aria-label={t('editor.design.label')}
          onKeyDown={(e) => onKeyDown(index, e)}
          onFocus={(e) => {
            if (e.target === e.currentTarget) onFocus(index);
          }}
        >
          {block.design_id ? (
            <DocsDesignPreview designId={block.design_id} onChange={() => onChange(index, { design_id: undefined })} />
          ) : (
            <DocsDesignPicker autoFocus={focused} onPick={(id) => onChange(index, { design_id: id })} />
          )}
        </div>
      );
    }

    if (block.type === 'database') {
      return (
        <DocsDatabaseBlock
          block={block}
          index={index}
          onChange={onChange}
          onFocus={onFocus}
          hooks={database}
        />
      );
    }

    if (block.type === 'table') {
      return <DocsTableBlock block={block} index={index} focused={focused} readOnly={readOnly} onChange={onChange} onKeyDown={onKeyDown} onFocus={onFocus} pageLinks={cellPageLinks} mentionPageId={cellMentionPage} />;
    }

    const isCheck = block.type === 'todo';
    const isToggle = isToggleBlock(block);
    const isCallout = block.type === 'callout';

    return (
      <div
        className={`docs-block docs-block-${block.type}${isToggle ? ' docs-block-toggleable' : ''}${block.collapsed && isToggle ? ' collapsed' : ''}${focused ? ' focused' : ''}`}
        data-index={index}
      >
        {isToggle && (
          <button
            type="button"
            className="docs-toggle-btn"
            aria-expanded={!block.collapsed}
            aria-label={block.collapsed ? t('editor.expand') : t('editor.collapse')}
            title={block.collapsed ? t('editor.expand') : t('editor.collapse')}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onChange(index, { collapsed: !block.collapsed })}
          >
            <DocsGlyph name="toggle" size={14} />
          </button>
        )}
        {isCallout && (
          <EmojiPicker
            value={block.icon ?? '💡'}
            triggerClassName="docs-callout-icon"
            triggerLabel={t('editor.calloutIcon')}
            onChange={(icon) => onChange(index, { icon })}
          >
            <span aria-hidden="true">{block.icon || '💡'}</span>
          </EmojiPicker>
        )}
        {isCheck && (
          <input
            type="checkbox"
            className="docs-check"
            checked={block.checked ?? false}
            onChange={(e) => onChange(index, { checked: e.target.checked })}
          />
        )}
        {block.type === 'code' && (
          <div className="docs-code-lang">
            <input
              className="docs-lang-input"
              value={block.language ?? ''}
              list="docs-code-languages"
              aria-label={t('editor.codeLanguage')}
              placeholder={t('editor.languagePlaceholder')}
              readOnly={readOnly}
              onChange={(e) => onChange(index, { language: e.target.value })}
            />
            <datalist id="docs-code-languages">
              {CODE_LANGUAGES.map((l) => (
                <option key={l} value={l} />
              ))}
            </datalist>
            <button
              type="button"
              className="docs-code-copy"
              onMouseDown={(e) => e.preventDefault()}
              onClick={(e) => {
                const btn = e.currentTarget;
                void navigator.clipboard?.writeText(htmlToFlatText(block.content)).then(() => {
                  btn.textContent = t('editor.codeCopied');
                  window.setTimeout(() => {
                    btn.textContent = t('editor.copyCode');
                  }, 1500);
                });
              }}
            >
              {t('editor.copyCode')}
            </button>
          </div>
        )}
        <div
          ref={(node) => {
            innerRef.current = node;
            if (typeof ref === 'function') ref(node);
            else if (ref) ref.current = node;
          }}
          role={blockRole(block.type, block.level)}
          aria-level={block.type === 'heading' ? block.level ?? 2 : undefined}
          data-index={listIndex}
          data-marker={block.type === 'numbered_list_item' && listIndex ? numberedMarker(listIndex, listDepth) : undefined}
          data-depth={block.type === 'bulleted_list_item' || block.type === 'numbered_list_item' ? listDepth % 3 : undefined}
          // .docs-toggle ya es el interruptor del menú de página: el texto del toggle usa otro nombre.
          className={`docs-editable docs-${block.type === 'toggle' ? 'toggle-text' : block.type}${block.level ? ` docs-h${block.level}` : ''}`}
          contentEditable={!readOnly}
          suppressContentEditableWarning
          dangerouslySetInnerHTML={initialHtml}
          data-placeholder={readOnly ? undefined : renderPlaceholder(block.type)}
          onInput={(e) => onChange(index, { content: serializeEditable(e.currentTarget) })}
          onPaste={(e) => {
            // Paste saneado: solo entra el subset HTML-lite (o texto escapado
            // en bloques de código); nada de spans/estilos/scripts de la web.
            e.preventDefault();
            const el = innerRef.current;
            if (!el) return;
            const cd = e.clipboardData;
            const html = cd.getData('text/html');
            // Archivos sin HTML (captura de pantalla, archivo copiado del
            // Finder/Explorador) o con un HTML sin texto ("Copiar imagen" en
            // la web): se suben como bloques. Con texto (Word, Excel) gana el texto.
            const files = Array.from(cd.files ?? []);
            const plain = cd.getData('text/plain');
            if (onPasteFiles && block.type !== 'code' && pasteTakesFiles(files, html, plain)) {
              onPasteFiles(index, files);
              return;
            }
            // Bloque sincronizado copiado en otra página.
            const synced = plain.trim().match(/^zerosoft-synced:([A-Za-z0-9_-]{8,64})$/);
            if (synced && onPasteSynced && block.type !== 'code') {
              onPasteSynced(index, synced[1]);
              return;
            }
            // Un link solo: entra como link y el editor ofrece mención, bookmark o embed.
            const url = block.type !== 'code' ? pastedUrl(plain) : null;
            if (url && onPasteUrl) {
              insertHtmlAtSelection(el, `<a href="${url.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}">${escapeHtml(url)}</a>`);
              onChange(index, { content: serializeEditable(el) });
              onPasteUrl(index, url);
              return;
            }
            // Varios párrafos, listas, headings o Markdown: bloques reales.
            if (onPasteBlocks && block.type !== 'code') {
              const blocks = pastedBlocks(html, cd.getData('text/plain'), block.type);
              if (blocks) {
                onPasteBlocks(index, blocks);
                return;
              }
            }
            let insert: string;
            if (block.type === 'code') {
              const text = html ? htmlToFlatText(html) : cd.getData('text/plain');
              insert = escapeHtml(text);
            } else if (html) {
              insert = sanitizeHtml(html).replace(/\n+$/g, '');
            } else {
              insert = escapeHtml(cd.getData('text/plain'));
            }
            if (!insert) return;
            insertHtmlAtSelection(el, insert);
            onChange(index, { content: serializeEditable(el) });
          }}
          onKeyDown={(e) => onKeyDown(index, e)}
          onFocus={() => onFocus(index)}
          onClick={onLinkClick}
        />
        {/* Código en Mermaid: el diagrama debajo, cuando se deja de escribir. */}
        {block.type === 'code' && isMermaidLang(block.language) && (
          <MermaidDiagram html={block.content} delay={600} keepLast className="docs-mermaid" />
        )}
        {isCheck && <TodoAccessorySlot block={block} />}
      </div>
    );
  },
);

/** Lo que la app quiera mostrar al lado del todo (ver DocsTodoAccessory). */
function TodoAccessorySlot({ block }: { block: DocsBlock }) {
  const render = useContext(DocsTodoAccessory);
  return render ? <>{render(block)}</> : null;
}

DocsBlockEditor.displayName = 'DocsBlockEditor';

/** Memo: con 500 bloques, tipear en uno no vuelve a dibujar los otros (el editor pasa props estables). */
export default memo(DocsBlockEditor);

function blockRole(type: DocsBlockType, level?: number): string | undefined {
  if (type === 'heading') {
    if (level === 1) return 'heading';
    if (level === 2) return 'heading';
    if (level === 3) return 'heading';
    return 'heading';
  }
  if (type === 'quote') return 'blockquote';
  return undefined;
}
