'use client';

import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import CrmIcon from './CrmIcon';
import PreviewActions, { RecentActivity, type RecentItem } from './PreviewActions';
import PropertiesPanel from './PropertiesPanel';
import { PreviewNav } from './RecordNav';
import { opensPreview } from './LeadsPreview';
import { useCrmLive } from './useCrmLive';
import { customPropFields } from './customPropFields';
import { ticketPropFields, type TicketForProps } from './ticketFields';
import type { CrmCustomFieldRow } from '@/lib/schema/types';
import { FULL_ACCESS, lockFields, type RecordWriteAccess } from '@/lib/crm-record-access-shared';

const Ctx = createContext<((id: string) => void) | null>(null);

type Option = { value: string; label: string };

/**
 * Vista previa lateral de los tickets (tabla y tablero), como la de leads y
 * negocios: un clic en el nombre la abre; Cmd/Ctrl+clic o "Abrir" van a la
 * ficha.
 */
export function TicketsPreviewProvider({
  owners,
  locale,
  ids,
  children,
}: {
  owners: Option[];
  locale: string;
  /** Los tickets en pantalla, en orden: ‹ › y j / k de la vista previa los recorren. */
  ids: readonly string[];
  children: ReactNode;
}) {
  const [previewId, setPreviewId] = useState<string | null>(null);
  const open = useCallback((id: string) => setPreviewId(id), []);
  return (
    <Ctx.Provider value={open}>
      {children}
      {previewId && (
        <TicketPreview
          id={previewId}
          locale={locale}
          owners={owners}
          onClose={() => setPreviewId(null)}
          nav={<PreviewNav ids={ids} id={previewId} onStep={setPreviewId} />}
        />
      )}
    </Ctx.Provider>
  );
}

/** Abre la vista previa de un ticket (null fuera del provider). */
export function useTicketPreview(): ((id: string) => void) | null {
  return useContext(Ctx);
}

/** Nombre del ticket en la tabla: abre la vista previa, con el botón "Abrir" al lado. */
export function TicketNameLink({ id, name }: { id: string; name: string }) {
  const t = useTranslations('crm');
  const open = useTicketPreview();
  const href = `/app/crm/tickets/${id}`;
  function onClick(e: MouseEvent<HTMLAnchorElement>) {
    if (!open || !opensPreview(e)) return;
    e.preventDefault();
    open(id);
  }
  return (
    <span className="hs-name">
      <Link href={href} className="cell-name" onClick={onClick} aria-haspopup="dialog" data-testid="record-name" title={name}>
        {name}
      </Link>
      <Link href={href} className="hs-open" title={t('listBar.openRecord')} aria-label={t('listBar.openRecord')} data-testid="record-open">
        <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
          <path d="M14 4h6v6" />
          <path d="M20 4l-9 9" />
          <path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
        </svg>
      </Link>
    </span>
  );
}

/** El ticket como lo devuelve GET /api/crm/tickets/<id> (asociados como columnas). */
interface PreviewTicket extends TicketForProps {
  stage_name: string | null;
  pipeline_id?: string | null;
  contact_id: string | null;
  contact_name: string | null;
  contact_email: string | null;
  contact_private?: boolean;
  company_id: string | null;
  company_name: string | null;
  company_private?: boolean;
  deal_id: string | null;
  deal_name: string | null;
  deal_private?: boolean;
  custom: string;
  /** Qué puede hacer con el ticket (sin permiso de edición, todo de solo lectura). */
  access?: RecordWriteAccess;
}

type FieldDef = CrmCustomFieldRow & { access?: 'edit' | 'read' | 'hidden' };

function parseCustom(json: string | undefined): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(json || '{}');
    return v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

function initials(name: string): string {
  const parts = name.replace(/[^\p{L}\p{N} ]/gu, ' ').trim().split(/\s+/).filter(Boolean);
  return ((parts[0]?.[0] ?? '') + (parts[1]?.[0] ?? '')).toUpperCase() || '·';
}

/**
 * El panel: propiedades editables en línea (PATCH /api/crm/tickets/<id>, con
 * los permisos de la ficha), acciones rápidas, asociados y actividad reciente.
 */
function TicketPreview({
  id,
  locale,
  owners,
  onClose,
  nav,
}: {
  id: string;
  locale: string;
  owners: Option[];
  onClose: () => void;
  nav?: ReactNode;
}) {
  const t = useTranslations('crm');
  const titleId = useId();
  const [ticket, setTicket] = useState<PreviewTicket | null>(null);
  const [pipelines, setPipelines] = useState<Array<Option & { stages: Option[] }>>([]);
  const [defs, setDefs] = useState<FieldDef[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [recent, setRecent] = useState<RecentItem[] | null>(null);
  const [recentLoading, setRecentLoading] = useState(false);
  const endpoint = `/api/crm/tickets/${id}`;
  const detailHref = `/app/crm/tickets/${id}`;

  const reloadSeq = useRef(0);
  const reload = useCallback(async () => {
    const seq = ++reloadSeq.current;
    const res = await fetch(endpoint, { cache: 'no-store' }).catch(() => null);
    if (!res?.ok || seq !== reloadSeq.current) return;
    const data = (await res.json()) as PreviewTicket;
    if (seq === reloadSeq.current) setTicket(data);
  }, [endpoint]);

  const recentSeq = useRef(0);
  const loadRecent = useCallback(async () => {
    const seq = ++recentSeq.current;
    setRecentLoading(true);
    const res = await fetch(`/api/crm/timeline?kind=ticket&id=${encodeURIComponent(id)}`, { cache: 'no-store' }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { items?: RecentItem[] } | null) : null;
    if (seq !== recentSeq.current) return;
    const items = [...(data?.items ?? [])].sort((a, b) => (a.created_at < b.created_at ? 1 : a.created_at > b.created_at ? -1 : 0));
    setRecent(items.slice(0, 3));
    setRecentLoading(false);
  }, [id]);

  // En vivo: si un compañero cambia este ticket (algo que esta persona ve), se vuelve a leer, con su actividad.
  useCrmLive({ record: { kind: 'ticket', id } }, () => {
    void reload();
    if (recent !== null) void loadRecent();
  });

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(false);
    Promise.all([
      fetch(endpoint, { cache: 'no-store' }).then((r) => (r.ok ? (r.json() as Promise<PreviewTicket>) : null)),
      fetch('/api/crm/ticket-pipelines')
        .then(async (r) =>
          r.ok ? ((await r.json()) as { rows: Array<{ id: string; name: string; stages: Array<{ id: string; name: string }> }> }).rows : [],
        )
        .catch(() => []),
      // Definiciones con el acceso de la persona: las ocultas no llegan, las de solo lectura vienen marcadas.
      fetch('/api/crm/custom-fields?entity=tickets')
        .then((r) => (r.ok ? (r.json() as Promise<{ rows: FieldDef[] }>) : { rows: [] }))
        .catch(() => ({ rows: [] as FieldDef[] })),
    ])
      .then(([data, pipelineRows, fieldRows]) => {
        if (cancelled) return;
        setTicket(data);
        setPipelines(pipelineRows.map((p) => ({ value: p.id, label: p.name, stages: p.stages.map((s) => ({ value: s.id, label: s.name })) })));
        setDefs(fieldRows.rows ?? []);
        setError(!data);
        setLoading(false);
      })
      .catch(() => {
        if (cancelled) return;
        setError(true);
        setLoading(false);
      });
    void loadRecent();
    return () => {
      cancelled = true;
    };
  }, [endpoint, attempt, loadRecent]);

  // Es un diálogo: el foco entra al abrir y vuelve a donde estaba al cerrar; Esc cierra y Tab no sale.
  const closeRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    closeRef.current?.focus();
    return () => previous?.focus?.();
  }, []);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        if (e.defaultPrevented) return;
        if (document.querySelector('dialog[open], .modal-overlay')) return;
        onClose();
        return;
      }
      if (e.key !== 'Tab') return;
      const items = Array.from(
        panelRef.current?.querySelectorAll<HTMLElement>('a[href], button:not([disabled]), input, select, textarea, summary, [tabindex="0"]') ?? [],
      );
      if (items.length === 0) return;
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement as HTMLElement | null;
      if (e.shiftKey && (active === first || !panelRef.current?.contains(active))) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (active === last || !panelRef.current?.contains(active))) {
        e.preventDefault();
        first.focus();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const custom = useMemo(() => parseCustom(ticket?.custom), [ticket?.custom]);
  const kindLabel = t('preview.kind.ticket');

  function section(sid: string, title: string, children: ReactNode) {
    return (
      <details key={sid} className="preview-sec" open data-preview-section={sid}>
        <summary className="preview-sec-head">
          <svg className="preview-sec-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true">
            <path d="m6 9 6 6 6-6" />
          </svg>
          <span className="preview-sec-title">{title}</span>
        </summary>
        <div className="preview-sec-body">{children}</div>
      </details>
    );
  }

  function assoc(label: string, href: string | null, name: string | null | undefined, isPrivate: boolean | undefined) {
    return (
      <div className="preview-fact">
        <dt>{label}</dt>
        <dd>{href && name ? <Link href={href}>{name}</Link> : isPrivate ? t('common.privateRecord') : t('tickets.none')}</dd>
      </div>
    );
  }

  let body: ReactNode = null;
  if (ticket) {
    // Las etapas del pipeline del ticket; con más de un pipeline, el pipeline es otra propiedad.
    const stages = (pipelines.find((p) => p.value === ticket.pipeline_id) ?? pipelines.find((p) => p.stages.some((s) => s.value === ticket.stage_id)))?.stages ?? [];
    const fields = lockFields((ticket.access ?? FULL_ACCESS).edit, t('recordAccess.readOnlyNote'), [
      ...ticketPropFields(ticket, { t, pipelines, stages, owners, locale }),
      ...customPropFields(defs, custom, { yes: t('common.yes'), no: t('common.no'), locale, owners, calculated: t('calcProps.readOnlyNote') }),
    ]);
    const stageName = stages.find((s) => s.value === ticket.stage_id)?.label ?? ticket.stage_name ?? '—';
    body = (
      <>
        <div className="preview-header">
          <div className="preview-ident">
            <span className="preview-avatar preview-avatar-ticket" aria-hidden="true">
              {initials(ticket.name)}
            </span>
            <h2 className="preview-title" id={titleId}>
              {ticket.name}
            </h2>
          </div>
          <dl className="preview-facts" data-testid="preview-facts">
            <div className="preview-fact preview-fact-stage">
              <dt>{t('tickets.form.stage')}</dt>
              <dd>{stageName}</dd>
            </div>
            <div className="preview-fact">
              <dt>{t('tickets.form.priority')}</dt>
              <dd>{ticket.priority ? t(`tickets.priority.${ticket.priority}` as 'tickets.priority.low') : '—'}</dd>
            </div>
          </dl>
        </div>
        <PreviewActions type="ticket" id={id} detailHref={detailHref} locale={locale} onLogged={() => void loadRecent()} />
        {section(
          'about',
          t('tickets.aboutSection'),
          <PropertiesPanel
            endpoint={endpoint}
            fields={fields}
            custom={custom}
            compactKeys={['pipelineId', 'stageId', 'priority', 'ownerId', 'source', 'description']}
            viewAllLabel={t('preview.allProps')}
            optimistic
            onSaved={() => void reload()}
          />,
        )}
        {section(
          'assoc',
          t('tickets.associations'),
          <dl className="preview-facts" data-testid="ticket-preview-assoc">
            {assoc(t('tickets.form.contact'), ticket.contact_id ? `/app/crm/contacts/${ticket.contact_id}` : null, ticket.contact_name ?? ticket.contact_email, ticket.contact_private)}
            {assoc(t('tickets.form.company'), ticket.company_id ? `/app/crm/companies/${ticket.company_id}` : null, ticket.company_name, ticket.company_private)}
            {assoc(t('tickets.form.deal'), ticket.deal_id ? `/app/crm/deals/${ticket.deal_id}` : null, ticket.deal_name, ticket.deal_private)}
          </dl>,
        )}
        {section('activity', t('previewActions.recent'), <RecentActivity items={recent} loading={recentLoading} locale={locale} href={`${detailHref}?tab=activity`} />)}
      </>
    );
  }

  return (
    <div className="preview-overlay" onClick={onClose} role="presentation">
      <aside
        ref={panelRef}
        className="preview-panel"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={ticket ? titleId : undefined}
        aria-label={ticket ? undefined : kindLabel}
        data-testid="record-preview"
      >
        <div className="preview-head">
          <span className="preview-kind">{kindLabel}</span>
          <span className="preview-head-tools">
            {nav}
            <button ref={closeRef} type="button" className="icon-btn preview-close" onClick={onClose} aria-label={t('common.close')}>
              <CrmIcon name="x" />
            </button>
          </span>
        </div>
        <div className="preview-body">
          {loading && (
            <div className="preview-loading" role="status" aria-label={t('record.loading')}>
              <span className="preview-skel preview-skel-title" />
              <span className="preview-skel" />
              <span className="preview-skel preview-skel-short" />
            </div>
          )}
          {!loading && error && (
            <div className="preview-error" role="alert">
              <p>{t('preview.loadError')}</p>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setAttempt((n) => n + 1)}>
                {t('preview.retry')}
              </button>
            </div>
          )}
          {!loading && !error && body}
        </div>
        <div className="preview-foot">
          <Link href={detailHref} className="btn btn-primary preview-open" data-testid="preview-open-record">
            {t('preview.openRecord')}
          </Link>
        </div>
      </aside>
    </div>
  );
}
