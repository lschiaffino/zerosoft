'use client';

import { useEffect, useRef, useState, type FocusEvent, type MouseEvent, type ReactNode } from 'react';
import { useSearchParams } from 'next/navigation';
import { useLocale, useTranslations } from 'next-intl';
import { Link, usePathname } from '@/i18n/navigation';
import { activeRouteTab } from '@/lib/settings-nav';
import { revealTab } from '@/lib/tab-row';

export interface SettingsTab {
  /** Valor del parámetro (modo query) o identificador. */
  key: string;
  label: string;
  /** Modo route: ruta de la sub-página (/app/crm/settings/pipelines). */
  href?: string;
  /** Modo route: otras rutas que también activan esta pestaña. */
  match?: string[];
}

/**
 * Navegación de ajustes. `layout="side"` (default) es la nav secundaria a la
 * izquierda tipo Vercel/Cal, que en <900px pasa a tabs con scroll; `"top"` son
 * tabs horizontales (.ui-tabs). Dos modos:
 * - route: cada tab es una sub-ruta (`href`, más `match` si cubre otras); activa la de prefijo más largo.
 * - query: cada tab es `?<param>=<key>` sobre la ruta actual (default: el primero).
 *
 *   <SettingsTabs mode="query" param="tab" items={[{ key: 'general', label: 'General' }, …]}>
 *     {tab === 'general' && <FormSection …/>}
 *   </SettingsTabs>
 */
export default function SettingsTabs({
  items,
  mode = 'route',
  param = 'tab',
  layout = 'side',
  label,
  children,
  className = '',
}: {
  items: SettingsTab[];
  mode?: 'route' | 'query';
  param?: string;
  layout?: 'side' | 'top';
  /** Nombre de la navegación para lectores de pantalla. Por defecto "Secciones". */
  label?: string;
  children?: ReactNode;
  className?: string;
}) {
  const t = useTranslations('common.ui');
  const locale = useLocale();
  const pathname = usePathname();
  const search = useSearchParams();
  // Hasta hidratar, las pestañas son <a> comunes: un clic temprano navega igual
  // (con <Link> el router todavía no está listo y el clic se perdía).
  const [hydrated, setHydrated] = useState(false);
  useEffect(() => setHydrated(true), []);
  // Red de seguridad: si la navegación suave no llega (el router de Next a veces
  // descarta el clic en páginas dinámicas pesadas), se navega de verdad.
  const pendingTarget = useRef<string | null>(null);
  const guard = (e: MouseEvent<HTMLAnchorElement>, target: string) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    pendingTarget.current = target;
    window.setTimeout(() => {
      if (pendingTarget.current !== target) return;
      pendingTarget.current = null;
      if (`${window.location.pathname}${window.location.search}` !== target) window.location.assign(target);
    }, 2500);
  };

  const hrefFor = (tab: SettingsTab): string => {
    if (mode === 'route') return tab.href ?? pathname;
    const qs = new URLSearchParams(search?.toString() ?? '');
    qs.set(param, tab.key);
    return `${pathname}?${qs.toString()}`;
  };

  let activeKey: string | undefined;
  if (mode === 'query') {
    const v = search?.get(param);
    activeKey = items.some((i) => i.key === v) ? (v as string) : items[0]?.key;
  } else {
    activeKey = activeRouteTab(items, pathname);
  }

  // Con tabs en una fila con scroll (mobile), la activa queda a la vista: la fila se mueve solo si está
  // cortada, así en reposo arranca con la primera pestaña entera. data-more-left/right marcan de qué lado
  // hay más pestañas. Se vuelve a mirar cuando llega la letra de la app o cambia el ancho de la fila o de
  // una pestaña, mientras la persona no haya corrido la fila.
  const navRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const mark = () => {
      const scrollable = nav.scrollWidth > nav.clientWidth + 1;
      nav.toggleAttribute('data-more-left', scrollable && nav.scrollLeft > 1);
      nav.toggleAttribute('data-more-right', scrollable && nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1);
    };
    let placed: number | null = null;
    const settle = () => {
      if (placed === null || Math.abs(nav.scrollLeft - placed) <= 1) {
        const active = nav.querySelector<HTMLElement>('[aria-current="page"]');
        if (active) revealTab(nav, active, 'center');
        placed = nav.scrollLeft;
      }
      mark();
    };
    settle();
    let live = true;
    void document.fonts?.ready.then(() => live && settle());
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(settle) : null;
    ro?.observe(nav);
    for (const tab of nav.children) ro?.observe(tab);
    nav.addEventListener('scroll', mark, { passive: true });
    return () => {
      live = false;
      ro?.disconnect();
      nav.removeEventListener('scroll', mark);
    };
  }, [activeKey]);

  // Con el teclado, la pestaña enfocada entra entera en la fila y fuera de la sombra del borde
  // (el navegador no corre una que ya asoma un poco). Solo con foco de teclado: con un clic o
  // un toque, correr la fila entre que se aprieta y se suelta movería la pestaña de abajo del dedo.
  const revealFocused = (e: FocusEvent<HTMLElement>) => {
    const el = e.target;
    const row = navRef.current;
    if (!row || !(el instanceof HTMLElement) || !el.matches(':focus-visible')) return;
    // Solo la fila, de costado (scrollIntoView correría también la página, p. ej. al volver a la ventana).
    revealTab(row, el, 'nearest');
  };

  const nav = (
    <nav
      ref={navRef}
      className={layout === 'side' ? 'ui-settings-nav' : 'ui-tabs'}
      aria-label={label ?? t('sections')}
      data-testid="settings-tabs"
      onFocus={revealFocused}
    >
      {items.map((tab) => {
        const props = {
          className: layout === 'side' ? 'ui-settings-link' : 'ui-tab',
          'aria-current': tab.key === activeKey ? ('page' as const) : undefined,
        };
        return hydrated ? (
          <Link
            key={tab.key}
            href={hrefFor(tab)}
            scroll={false}
            onClick={(e) => guard(e, `/${locale}${hrefFor(tab)}`)}
            {...props}
          >
            {tab.label}
          </Link>
        ) : (
          <a key={tab.key} href={`/${locale}${hrefFor(tab)}`} {...props}>
            {tab.label}
          </a>
        );
      })}
    </nav>
  );

  if (layout === 'top') {
    return (
      <div className={`ui-page ${className}`.trim()}>
        {nav}
        {children}
      </div>
    );
  }
  return (
    <div className={`ui-settings ${className}`.trim()}>
      {nav}
      <div className="ui-settings-content">{children}</div>
    </div>
  );
}
