'use client';

import { useCallback, useEffect, useRef, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'next-intl';
import type { CrewStatus } from '@/lib/crew/types';

export async function api<T = Record<string, unknown>>(url: string, init: RequestInit & { json?: unknown } = {}): Promise<{ ok: boolean; status: number; data: T & { error?: string } }> {
  const { json, ...rest } = init;
  try {
    const res = await fetch(url, {
      ...rest,
      headers: { ...(json !== undefined ? { 'content-type': 'application/json' } : {}), ...(rest.headers ?? {}) },
      body: json !== undefined ? JSON.stringify(json) : rest.body,
      cache: 'no-store',
    });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: 'network' } as T & { error?: string } };
  }
}

const KNOWN_ERRORS = new Set([
  'group_too_few',
  'group_base_differs',
  'no_new_changes',
  'plan_too_small',
  'no_pr',
  'preview_not_configured',
  'forbidden',
  'file_changed',
  'file_not_found',
  'ai_disabled',
  'ai_quota',
  'draft_failed',
  'pr_not_found',
  'github_no_read',
  'feedback_gone',
  'feedback_too_long',
  'runner_not_configured',
  'agent_not_available',
  'model_not_available',
  'prompt_required',
  'repo_not_found',
  'repo_not_connected',
  'too_many_active',
  'invalid_branch',
  'branch_not_found',
  'github_unauthorized',
  'github_rate_limited',
  'github_no_write',
  'github_workflow_scope',
  'github_rejected',
  'github_error',
  'pr_exists',
  'not_done',
  'no_changes',
  'not_running',
  'not_found',
  'issue_not_found',
  'gh_issue_not_found',
  'github_no_issues',
  'rate_limited',
  'invalid_input',
  'network',
  'sandbox_error',
  'clone_failed',
  'branch_failed',
  'network_policy_unavailable',
  'credential_scrub_failed',
  'sandbox_gone',
  'timeout',
  'agent_install_failed',
  'agent_failed',
  'changes_too_large',
  'stream_failed',
  'still_running',
  'too_many_follow_ups',
  'branch_moved',
  'restore_failed',
  'setup_failed',
  'notes_too_long',
  'forbidden',
  'invalid_key',
  'spend_limit_reached',
  'invalid_limit',
  'not_ready',
  'terminal_unavailable',
]);

/** Dólares con centavos en el idioma de la UI (lo que costó una tarea, el gasto del mes). */
export function useUsd() {
  const f = useFormatter();
  return useCallback((usd: number) => f.number(usd, { style: 'currency', currency: 'USD', minimumFractionDigits: 2, maximumFractionDigits: 2 }), [f]);
}

/** Texto de un código de error de Crew en el idioma de la UI. */
export function useErrorText() {
  const t = useTranslations('crew.errors');
  return useCallback((code: string | undefined) => t(code && KNOWN_ERRORS.has(code) ? code : 'generic'), [t]);
}

/** Estado de una tarea: un cuadrado de color y el texto (sin pastillas). */
export function StatusMark({ status }: { status: CrewStatus }) {
  const t = useTranslations('crew.status');
  return (
    <span className="cw-status" data-status={status} data-testid="crew-status">
      <i aria-hidden="true" />
      {t(status)}
    </span>
  );
}

/** Modal de la app (<dialog class="ui-modal">): Esc y clic en el telón cierran. */
/** El punto cae fuera del recuadro del diálogo, sobre el fondo (el clic en el fondo también llega con target = <dialog>). */
export function outsideRect(r: { left: number; right: number; top: number; bottom: number }, x: number, y: number): boolean {
  return x < r.left || x > r.right || y < r.top || y > r.bottom;
}

export function CrewDialog({ open, title, onClose, children, testId }: { open: boolean; title: string; onClose: () => void; children: ReactNode; testId?: string }) {
  const ref = useRef<HTMLDialogElement>(null);
  // Cierra solo un clic que empieza y termina en el fondo. Seleccionar texto arrastrando hasta afuera manda el clic al
  // <dialog> (el ancestro común) y antes lo cerraba con lo escrito adentro.
  const downOutside = useRef(false);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog
      ref={ref}
      className="ui-modal cw-dialog"
      aria-label={title}
      data-testid={testId}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        downOutside.current = e.target === e.currentTarget && outsideRect(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY);
      }}
      onClick={(e) => {
        const pressed = downOutside.current;
        downOutside.current = false;
        if (pressed && e.target === e.currentTarget && outsideRect(e.currentTarget.getBoundingClientRect(), e.clientX, e.clientY)) onClose();
      }}
    >
      {open && (
        <>
          <div className="ui-modal-head">
            <h2 className="ui-modal-title">{title}</h2>
          </div>
          {children}
        </>
      )}
    </dialog>
  );
}

/** "hace 3 min" en el idioma de la UI, sin dependencias. */
export function useAgo() {
  const t = useTranslations('crew.time');
  return useCallback(
    (iso: string | null, now = Date.now()) => {
      if (!iso) return '';
      const s = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
      if (s < 60) return t('now');
      const m = Math.round(s / 60);
      if (m < 60) return t('minutes', { n: m });
      const h = Math.round(m / 60);
      if (h < 48) return t('hours', { n: h });
      return t('days', { n: Math.round(h / 24) });
    },
    [t],
  );
}

