'use client';

/**
 * La barra "/" entre dos partes del breadcrumb es un botón: abre las páginas que cuelgan de la parte
 * de la izquierda (las hermanas de la de la derecha), como el menú de hermanas del breadcrumb de
 * Notion. Así se pasa a la página de al lado sin abrir el sidebar. La lista sale del mismo pedido que
 * despliega una página en el sidebar (solo lo que quien mira puede ver).
 */
import { useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import { ContextMenu, type ContextMenuAnchor, type ContextMenuItem } from '@/components/ui/ContextMenu';
import { siblingItems, type SiblingRow } from '@/lib/docs-breadcrumb-siblings';
import DocsPageIcon from './DocsPageIcon';

export default function DocsBreadcrumbSiblings({ parentId, parentTitle, currentId }: { parentId: string; parentTitle: string; currentId: string }) {
  const t = useTranslations('docs');
  const router = useRouter();
  const btn = useRef<HTMLButtonElement | null>(null);
  const [anchor, setAnchor] = useState<ContextMenuAnchor | null>(null);
  const [items, setItems] = useState<ContextMenuItem[]>([]);
  const [busy, setBusy] = useState(false);
  /** El menú estaba abierto al apretar: el clic que sigue lo cerró (afuera del menú) y no tiene que reabrirlo. */
  const wasOpen = useRef(false);
  const label = t('editor.siblings', { title: parentTitle || t('untitled') });

  const open = async () => {
    const el = btn.current;
    if (!el || busy) return;
    setBusy(true);
    let next: ContextMenuItem[];
    try {
      const res = await fetch(`/api/docs/pages?parent=${encodeURIComponent(parentId)}`, { cache: 'no-store' });
      if (!res.ok) throw new Error(String(res.status));
      const rows = ((await res.json()) as { rows?: SiblingRow[] }).rows ?? [];
      next = siblingItems(rows, currentId, t('untitled')).map((r) => ({
        key: r.id,
        label: r.title,
        current: r.current,
        icon: <DocsPageIcon icon={r.icon} pageId={r.id} size={14} />,
        onSelect: r.current ? undefined : () => router.push(`/app/docs/${r.id}`),
      }));
      if (!next.length) next = [{ key: 'empty', label: t('editor.siblingsEmpty') }];
    } catch {
      next = [{ key: 'retry', label: t('editor.siblingsError'), onSelect: () => requestAnimationFrame(() => void open()) }];
    } finally {
      setBusy(false);
    }
    // Se mide al abrir: el botón puede haberse movido mientras llegaba la lista.
    const r = el.getBoundingClientRect();
    setItems(next);
    setAnchor({ x: r.left, y: r.bottom + 4, label, returnFocus: el });
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        className="docs-breadcrumb-sep"
        aria-label={label}
        title={label}
        aria-haspopup="menu"
        aria-expanded={!!anchor}
        aria-busy={busy || undefined}
        data-testid="docs-breadcrumb-siblings"
        onPointerDown={() => {
          wasOpen.current = !!anchor;
        }}
        onClick={() => {
          if (wasOpen.current || anchor) {
            wasOpen.current = false;
            setAnchor(null);
            return;
          }
          void open();
        }}
      >
        <span aria-hidden="true">/</span>
      </button>
      <ContextMenu anchor={anchor} items={items} onClose={() => setAnchor(null)} />
    </>
  );
}
