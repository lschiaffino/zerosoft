'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import type { ChatProposal, ProposalKind } from '@/lib/wa-insights';

/** Dónde se puede crear un seguimiento: lo que propone la IA (tarea, ticket) o un issue de Track, que elige la persona. */
export type ProposalTarget = ProposalKind | 'issue';

export interface CreatedRef {
  kind: ProposalTarget;
  href: string;
  /** "#12 Título" de un ticket, "WEB-12 Título" de un issue o el título de la tarea. */
  label: string;
}

export type CreateResult = { ok: true; created: CreatedRef } | { ok: false; code: string };

interface TrackTeam {
  id: string;
  name: string;
}

/**
 * Los teams de Track a los que puede ir un issue (los que la persona ve, /api/track/projects?meta=1): se piden una
 * vez por página, la primera vez que alguien elige "Issue de Track". Un error no queda guardado (se reintenta).
 */
let teamsLoad: Promise<TrackTeam[]> | null = null;
function loadTeams(): Promise<TrackTeam[]> {
  teamsLoad ??= fetch('/api/track/projects?meta=1')
    .then(async (r) => {
      if (!r.ok) throw new Error(String(r.status));
      const d = (await r.json()) as { rows?: Array<{ id: string; name: string }> };
      return (d.rows ?? []).map((x) => ({ id: x.id, name: x.name }));
    })
    .catch((err: unknown) => {
      teamsLoad = null;
      throw err;
    });
  return teamsLoad;
}
const TEAM_KEY = 'zs-ai-issue-team';
function lastTeam(): string {
  try {
    return localStorage.getItem(TEAM_KEY) ?? '';
  } catch {
    return '';
  }
}

interface Row extends Omit<ChatProposal, 'kind'> {
  kind: ProposalTarget;
  /** El team de Track del issue (solo si kind es 'issue'). */
  team?: string;
  key: string;
  /** El título que propuso la IA (antes de editarlo): con eso se reconoce en otra pasada lo ya creado. */
  origin: string;
  state: 'open' | 'busy' | 'created' | 'dismissed';
  created?: CreatedRef;
  failed?: string;
}

/**
 * En la memoria de esta pestaña del navegador (nada se guarda en el servidor): cómo quedó cada propuesta de un
 * resultado, para que cerrar y abrir el panel no vuelva a ofrecer crear lo creado, y lo creado en cada chat, para que
 * "Resumir de nuevo" lo muestre creado en vez de ofrecerlo otra vez.
 */
const rowsBySeq = new Map<number, Row[]>();
const createdByChat = new Map<string, Map<string, CreatedRef>>();
const originKey = (title: string) => title.trim().toLowerCase();

/**
 * Los seguimientos que propone la IA (pestaña IA, Lines e Inbox): cada uno con su título y, si es tarea o issue, sus
 * notas (se pueden cambiar o borrar antes de crear), su prioridad y dónde va: tarea, ticket (Lines) o issue de Track
 * en el team que se elija, con un link de vuelta al chat. Nada se crea sin "Crear"; "Descartar" lo saca de la lista.
 * En Inbox sin el CRM (`canCreate` false) no se ofrecen como tarea, pero sí como issue.
 */
export default function ChatAiProposals({
  chatKey,
  seq,
  proposals,
  kinds,
  canCreate,
  where,
  create,
  chatHref,
  sectionClass,
  titleClass,
}: {
  chatKey: string;
  /** El resultado del que vienen (cambia con cada "Resumir"). */
  seq: number;
  proposals: ChatProposal[];
  kinds: readonly ProposalTarget[];
  /** Si se pueden crear tareas y tickets (Inbox sin el CRM: no). Los issues de Track no dependen de esto. */
  canCreate: boolean;
  where: string;
  /** Crea una tarea o un ticket (cada app); los issues de Track los crea este componente. */
  create: (p: ChatProposal) => Promise<CreateResult>;
  /** El link al chat que lleva la descripción del issue. */
  chatHref: string;
  sectionClass: string;
  titleClass: string;
}) {
  const t = useTranslations('groups.wa.details.ai');
  const te = useTranslations('common.aiCompose.errors');
  const can = (k: ProposalTarget) => k === 'issue' || canCreate;
  const [rows, setRows] = useState<Row[]>(() => {
    const done = createdByChat.get(chatKey);
    const start =
      rowsBySeq.get(seq) ??
      proposals.map((p, i): Row => {
        const created = done?.get(originKey(p.title));
        return { ...p, key: String(i), origin: p.title, state: created ? 'created' : 'open', created };
      });
    rowsBySeq.set(seq, start);
    return start;
  });
  // El estado va primero a la memoria de la pestaña: un "Crear" que termina con el panel cerrado igual queda anotado.
  const patch = (key: string, change: Partial<Row>) => {
    const next = (rowsBySeq.get(seq) ?? rows).map((r) => (r.key === key ? { ...r, ...change } : r));
    rowsBySeq.set(seq, next);
    setRows(next);
  };

  // Los teams de Track, recién cuando alguna propuesta abierta va como issue.
  const [teams, setTeams] = useState<TrackTeam[] | null | 'error'>(null);
  const wantsTeams = rows.some((r) => r.kind === 'issue' && r.state === 'open');
  useEffect(() => {
    if (!wantsTeams || teams !== null) return;
    let live = true;
    loadTeams().then(
      (list) => live && setTeams(list),
      () => live && setTeams('error'),
    );
    return () => {
      live = false;
    };
  }, [wantsTeams, teams]);
  // Con los teams a mano, cada issue sin team arranca en el último usado (o el primero).
  useEffect(() => {
    if (!Array.isArray(teams) || !teams.length) return;
    const saved = lastTeam();
    const pick = teams.some((x) => x.id === saved) ? saved : teams[0].id;
    const now = rowsBySeq.get(seq) ?? rows;
    if (!now.some((r) => r.kind === 'issue' && !r.team)) return;
    const next = now.map((r) => (r.kind === 'issue' && !r.team ? { ...r, team: pick } : r));
    rowsBySeq.set(seq, next);
    setRows(next);
  }, [teams, rows, seq]);

  const errorText = (code: string) => {
    if (code === 'crm_off') return t('crmOff');
    if (code === 'rate_limited') return t('createBusy');
    if (code === 'not_found' || code === 'unauthorized') return te('gone');
    if (code === 'network' || code === 'network_error') return te('offline');
    return t('createError');
  };

  // Issue de Track: en el team elegido, con las notas y un link de vuelta al chat (sin mensajes ni teléfonos).
  const createIssue = async (r: Row): Promise<CreateResult> => {
    const notes = r.notes.trim();
    const text = `${notes ? `${notes}\n\n` : ''}${t('issueFrom')} [${t('issueChatLink')}](${chatHref})`;
    try {
      const res = await fetch(`/api/track/projects/${encodeURIComponent(r.team ?? '')}/issues`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: r.title.trim(), priority: r.priority, description: [{ type: 'text', text }] }),
      });
      const d = (await res.json().catch(() => ({}))) as { identifier?: string; title?: string; error?: string };
      if (!res.ok || !d.identifier) {
        return { ok: false, code: res.status === 429 ? 'rate_limited' : res.status === 404 ? 'not_found' : (d.error ?? 'failed') };
      }
      try {
        localStorage.setItem(TEAM_KEY, r.team ?? '');
      } catch {
        // Sin almacenamiento: la próxima vez arranca en el primer team.
      }
      return { ok: true, created: { kind: 'issue', href: `/app/track/issue/${d.identifier}`, label: `${d.identifier} ${d.title || r.title.trim()}` } };
    } catch {
      return { ok: false, code: 'network' };
    }
  };

  const approve = async (r: Row) => {
    // Dos clics seguidos crean uno solo: el estado se mira en la memoria, que cambia antes de volver a pintar.
    const now = (rowsBySeq.get(seq) ?? rows).find((x) => x.key === r.key);
    if (!r.title.trim() || now?.state !== 'open') return;
    if (r.kind === 'issue' && !r.team) return;
    patch(r.key, { state: 'busy', failed: undefined });
    // Un ticket no lleva notas (no tiene dónde): solo el título y la prioridad.
    const res =
      r.kind === 'issue'
        ? await createIssue(r)
        : await create({ title: r.title.trim(), notes: r.kind === 'task' ? r.notes.trim() : '', kind: r.kind, priority: r.priority });
    if (res.ok) {
      const done = createdByChat.get(chatKey) ?? new Map<string, CreatedRef>();
      done.set(originKey(r.origin), res.created);
      createdByChat.set(chatKey, done);
      patch(r.key, { state: 'created', created: res.created });
    } else patch(r.key, { state: 'open', failed: res.code });
  };

  const createdText = (k: ProposalTarget) => (k === 'ticket' ? t('createdTicket') : k === 'issue' ? t('createdIssue') : t('createdTask'));

  const visible = rows.filter((r) => r.state !== 'dismissed');
  return (
    <section className={sectionClass} data-testid="details-ai-proposals">
      <h3 className={titleClass}>{t('proposalsTitle')}</h3>
      {visible.length === 0 ? (
        <p className="ui-help">{t('noProposals')}</p>
      ) : (
        <ul className="wa-ai-plist">
          {visible.map((r) => (
            <li key={r.key} className="wa-ai-proposal" data-testid="details-ai-proposal" data-state={r.state} data-kind={r.kind}>
              {r.state === 'created' && r.created ? (
                <p className="wa-ai-done" role="status">
                  <span>{createdText(r.created.kind)}</span>{' '}
                  <Link href={r.created.href} data-testid="details-ai-created-link">
                    {r.created.label}
                  </Link>
                </p>
              ) : (
                <>
                  <input
                    className="input"
                    data-testid="details-ai-proposal-title"
                    value={r.title}
                    maxLength={200}
                    aria-label={t('titleLabel')}
                    disabled={r.state === 'busy' || !can(r.kind)}
                    onChange={(e) => patch(r.key, { title: e.target.value })}
                  />
                  {r.kind !== 'ticket' && can(r.kind) && (
                    <textarea
                      className="input wa-ai-input"
                      data-testid="details-ai-proposal-notes"
                      rows={2}
                      maxLength={4000}
                      value={r.notes}
                      placeholder={t('notesPlaceholder')}
                      aria-label={t('notesLabel')}
                      disabled={r.state === 'busy'}
                      onChange={(e) => patch(r.key, { notes: e.target.value })}
                    />
                  )}
                  {r.kind === 'task' && !can(r.kind) && r.notes && (
                    <p className="ui-help" dir="auto">
                      {r.notes}
                    </p>
                  )}
                  <div className="wa-ai-prow">
                    <span className="ui-help">
                      {t('priorityLabel')}: {t(`priority.${r.priority}`)}
                    </span>
                    {kinds.length > 1 && (
                      <select
                        className="select wa-ai-kind"
                        data-testid="details-ai-proposal-kind"
                        value={r.kind}
                        aria-label={t('kindLabel')}
                        disabled={r.state === 'busy'}
                        onChange={(e) => patch(r.key, { kind: e.target.value as ProposalTarget, failed: undefined })}
                      >
                        {kinds.map((k) => (
                          <option key={k} value={k}>
                            {t(`kind.${k}`)}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                  {r.kind === 'issue' &&
                    (teams === null ? (
                      <p className="ui-help" data-testid="details-ai-teams-loading">
                        {t('teamsLoading')}
                      </p>
                    ) : teams === 'error' ? (
                      <div className="wa-ai-prow">
                        <p className="ui-help wa-ai-error" role="alert" data-testid="details-ai-teams-error">
                          {t('teamsError')}
                        </p>
                        <button type="button" className="btn btn-ghost btn-sm" data-testid="details-ai-teams-retry" onClick={() => setTeams(null)}>
                          {t('retry')}
                        </button>
                      </div>
                    ) : teams.length === 0 ? (
                      <p className="ui-help" data-testid="details-ai-no-teams">
                        {t('noTeams')}
                      </p>
                    ) : (
                      <label className="wa-ai-team">
                        <span className="ui-help">{t('teamLabel')}</span>
                        <select
                          className="select wa-ai-kind"
                          data-testid="details-ai-proposal-team"
                          value={r.team ?? ''}
                          disabled={r.state === 'busy'}
                          onChange={(e) => patch(r.key, { team: e.target.value })}
                        >
                          {teams.map((x) => (
                            <option key={x.id} value={x.id}>
                              {x.name}
                            </option>
                          ))}
                        </select>
                      </label>
                    ))}
                  {r.failed && (
                    <p className="ui-help wa-ai-error" role="alert" data-testid="details-ai-create-error">
                      {errorText(r.failed)}
                    </p>
                  )}
                  <div className="wa-ai-actions">
                    {can(r.kind) && (
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        data-testid="details-ai-create"
                        aria-disabled={r.state === 'busy' || !r.title.trim() || (r.kind === 'issue' && !r.team) || undefined}
                        aria-busy={r.state === 'busy' || undefined}
                        onClick={() => void approve(r)}
                      >
                        {r.state === 'busy' ? t('creating') : t('create')}
                      </button>
                    )}
                    <button type="button" className="btn btn-ghost btn-sm" data-testid="details-ai-dismiss" disabled={r.state === 'busy'} onClick={() => patch(r.key, { state: 'dismissed' })}>
                      {t('dismiss')}
                    </button>
                  </div>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="ui-help">{canCreate ? where : `${t('crmOff')} ${t('issueStill')}`}</p>
    </section>
  );
}
