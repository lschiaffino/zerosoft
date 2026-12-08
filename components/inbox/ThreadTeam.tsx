'use client';

import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { mentionQueryAt, mentionSegments, mentionSuggestions, mentionText, type Mentionable } from '@/lib/crm-mentions';
import type { TeamComment, TeamPerson, ThreadTeam as Team } from '@/lib/inbox/team';
import { formatTimeAgo } from '@/lib/datetime';
import Avatar from '@/components/groups/wa/Avatar';
import { Close, UserPlus } from '@/components/groups/wa/icons';
import { useDismiss } from '@/components/groups/wa/useDismiss';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useVisiblePoll } from '@/lib/use-visible-poll';
import { api } from './api';

/** Abre la pestaña Equipo del panel del hilo (components/groups/wa/DetailsTabs.tsx). */
export const TEAM_TAB = 'team';

/** Cada cuánto se releen los comentarios y la gente con la pestaña a la vista. */
export const LIVE_MS = 10_000;

const name = (p: Pick<TeamPerson, 'name' | 'email'>) => p.name || p.email;
const asMentionable = (p: TeamPerson): Mentionable => ({ id: p.id, name: p.name || null, email: p.email });

/**
 * Pestaña Equipo de un hilo de Inbox (correo o chat de WhatsApp), como Missive o Front: con quién está compartido,
 * compartir con personas del workspace (solo la dueña) y los comentarios internos con @menciones. Los comentarios no
 * salen nunca al cliente (lib/inbox/team.ts). La usan el panel del hilo propio y la vista de un hilo compartido.
 */
export default function ThreadTeam({
  threadId,
  initial,
  onLeft,
  onError,
}: {
  threadId: string;
  /** Ya cargado (la vista de un hilo compartido lo trae con los mensajes). */
  initial?: Team | null;
  /** Quien recibió el hilo dejó de tenerlo: se sacó, o la dueña dejó de compartirlo mientras lo miraba ('revoked'). */
  onLeft?: (why?: 'revoked') => void;
  onError?: (code: string) => void;
}) {
  const t = useTranslations('inbox.team');
  const locale = useLocale();
  const [team, setTeam] = useState<Team | null>(initial ?? null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [pickOpen, setPickOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const [removing, setRemoving] = useState<TeamPerson | null>(null);
  const pickBtn = useRef<HTMLButtonElement>(null);
  const pickMenu = useRef<HTMLDivElement>(null);
  const fail = useCallback((code?: string) => onError?.(code || 'generic'), [onError]);
  // Cada cambio propio (comentar, borrar, compartir) suma uno al salir y otro al volver: una relectura que se cruzó con
  // él llega vieja y no lo pisa.
  const edits = useRef(0);
  const roleRef = useRef<Team['role'] | null>(initial?.role ?? null);
  roleRef.current = team?.role ?? roleRef.current;
  const onLeftRef = useRef(onLeft);
  onLeftRef.current = onLeft;

  const load = useCallback(
    async (quiet = false) => {
      const at = edits.current;
      const r = await api<{ team: Team }>(`/api/inbox/team?thread=${encodeURIComponent(threadId)}`);
      if (at !== edits.current) return;
      if (r.ok) {
        setTeam(r.data.team);
        setFailed(false);
        return;
      }
      // Quien lo recibió y la dueña dejó de compartirlo mientras lo miraba: se va, como al sacarlo a mano.
      if (quiet && r.status === 404 && roleRef.current === 'shared') return onLeftRef.current?.('revoked');
      // Una relectura de fondo que falla (sin red un momento) deja lo que se ve.
      if (!quiet) setFailed(true);
    },
    [threadId],
  );

  useEffect(() => {
    if (initial && retry === 0) return;
    void load();
  }, [load, initial, retry]);

  // Comentarios en vivo, como Front: mientras la pestaña está a la vista se relee cada 10 s (y al volver a ella), así
  // lo que comenta el resto aparece sin volver a abrir el hilo. Sin foco, cada minuto.
  const polled = useRef(false);
  useVisiblePoll(
    () => {
      // La primera vuelta es la carga de arriba.
      if (!polled.current) {
        polled.current = true;
        return;
      }
      return load(true);
    },
    LIVE_MS,
    { unfocusedMs: 60_000 },
  );

  useDismiss(pickOpen, () => setPickOpen(false), [pickBtn, pickMenu]);

  const share = async (p: TeamPerson) => {
    edits.current++;
    setBusy(true);
    const r = await api<{ team: Team }>('/api/inbox/team', { method: 'POST', json: { op: 'share', thread: threadId, userIds: [p.id] } });
    edits.current++;
    setBusy(false);
    if (r.ok) {
      setTeam(r.data.team);
      if (!r.data.team.candidates.length) setPickOpen(false);
    } else fail(r.data.error);
  };

  const unshare = async (p: TeamPerson) => {
    edits.current++;
    setRemoving(null);
    const r = await api('/api/inbox/team', { method: 'POST', json: { op: 'unshare', thread: threadId, userId: p.id } });
    edits.current++;
    if (!r.ok) return fail(r.data.error);
    if (team?.role === 'shared') return onLeft?.();
    await load();
  };

  const send = async () => {
    const body = text.trim();
    if (!body || busy) return;
    edits.current++;
    setBusy(true);
    const r = await api<{ comment: TeamComment }>('/api/inbox/team', { method: 'POST', json: { op: 'comment', thread: threadId, body } });
    edits.current++;
    setBusy(false);
    if (!r.ok) return fail(r.data.error);
    setText('');
    setTeam((x) => (x ? { ...x, comments: [...x.comments, r.data.comment] } : x));
  };

  const remove = async (c: TeamComment) => {
    edits.current++;
    const r = await api('/api/inbox/team', { method: 'POST', json: { op: 'deleteComment', id: c.id } });
    edits.current++;
    if (!r.ok) return fail(r.data.error);
    setTeam((x) => (x ? { ...x, comments: x.comments.filter((y) => y.id !== c.id) } : x));
  };

  if (failed && !team) {
    return (
      <section className="ib-wa-card ib-team" data-testid="inbox-team">
        <p className="ib-help" role="alert">
          {t('loadError')}{' '}
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRetry((n) => n + 1)}>
            {t('retry')}
          </button>
        </p>
      </section>
    );
  }
  if (!team) {
    return (
      <section className="ib-wa-card ib-team" data-testid="inbox-team" aria-busy="true">
        <span className="ui-skeleton ui-skeleton-row" />
        <span className="ui-skeleton ui-skeleton-row" />
      </section>
    );
  }

  const owner = team.role === 'owner';
  const everyone: Mentionable[] = [team.owner, ...team.shares].map(asMentionable);

  return (
    <div className="ib-team" data-testid="inbox-team" data-role={team.role}>
      <section className="ib-wa-card" aria-labelledby={`ib-team-people-${threadId}`}>
        <div className="ib-team-head">
          <h3 className="ib-wa-card-title" id={`ib-team-people-${threadId}`}>
            {t('sharedWith')}
          </h3>
          {owner && (
            <div className="ib-team-pick">
              <button
                ref={pickBtn}
                type="button"
                className="btn btn-secondary btn-sm"
                aria-expanded={pickOpen}
                aria-haspopup="menu"
                onClick={() => setPickOpen((o) => !o)}
                data-testid="inbox-team-share"
              >
                <UserPlus size={16} />
                <span>{t('share')}</span>
              </button>
              {pickOpen && (
                <div ref={pickMenu} className="ib-team-menu" role="menu" aria-label={t('shareWith')} data-testid="inbox-team-candidates">
                  {team.candidates.length === 0 ? (
                    <p className="ib-help">{t('noCandidates')}</p>
                  ) : (
                    team.candidates.map((p) => (
                      <button key={p.id} type="button" role="menuitem" className="ib-team-menu-item" disabled={busy} onClick={() => void share(p)} data-testid="inbox-team-candidate" data-user={p.id}>
                        <Avatar name={name(p)} kind="dm" src={p.image || undefined} seed={p.id} size={24} />
                        <span className="ib-team-name">{name(p)}</span>
                        {p.name && <span className="ib-dim ib-team-mail">{p.email}</span>}
                      </button>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        <ul className="ib-team-people" data-testid="inbox-team-people">
          <li className="ib-team-person">
            <Avatar name={name(team.owner)} kind="dm" src={team.owner.image || undefined} seed={team.owner.id} size={28} />
            <span className="ib-team-name">{name(team.owner)}</span>
            <span className="ib-dim">{t('ownerTag')}</span>
          </li>
          {team.shares.map((p) => (
            <li key={p.id} className="ib-team-person" data-testid="inbox-team-person" data-user={p.id}>
              <Avatar name={name(p)} kind="dm" src={p.image || undefined} seed={p.id} size={28} />
              <span className="ib-team-name">{name(p)}</span>
              {owner && (
                <button type="button" className="wa-icon-btn" onClick={() => setRemoving(p)} aria-label={t('unshare', { name: name(p) })} title={t('unshare', { name: name(p) })} data-testid="inbox-team-unshare">
                  <Close size={16} />
                </button>
              )}
            </li>
          ))}
        </ul>
        {owner && team.shares.length === 0 && <p className="ib-help">{t('privateHelp')}</p>}
        {!owner && (
          <button type="button" className="btn btn-ghost btn-sm ib-team-leave" onClick={() => setRemoving(team.shares.find((s) => s.id === team.me) ?? null)} data-testid="inbox-team-leave">
            {t('leave')}
          </button>
        )}
      </section>

      <section className="ib-wa-card" aria-labelledby={`ib-team-comments-${threadId}`}>
        <h3 className="ib-wa-card-title" id={`ib-team-comments-${threadId}`}>
          {t('comments')}
        </h3>
        <p className="ib-help">{t('commentsHelp')}</p>
        {team.comments.length === 0 ? (
          <p className="ib-dim ib-team-empty" data-testid="inbox-team-empty">
            {t('noComments')}
          </p>
        ) : (
          <ol className="ib-team-comments" data-testid="inbox-team-comments">
            {team.comments.map((c) => (
              <li key={c.id} className="ib-team-comment" data-testid="inbox-team-comment">
                <div className="ib-team-comment-head">
                  <span className="ib-team-name">{c.authorName}</span>
                  <time className="ib-dim" dateTime={c.createdAt} title={new Date(c.createdAt).toLocaleString(locale)}>
                    {formatTimeAgo(c.createdAt, locale)}
                  </time>
                  {c.canDelete && (
                    <button type="button" className="wa-icon-btn ib-team-del" onClick={() => void remove(c)} aria-label={t('deleteComment')} title={t('deleteComment')} data-testid="inbox-team-comment-delete">
                      <Close size={14} />
                    </button>
                  )}
                </div>
                <p className="ib-team-body" dir="auto">
                  {mentionSegments(c.body, everyone).map((s, i) =>
                    s.mention ? (
                      <span key={i} className="ib-team-mention">
                        {s.text}
                      </span>
                    ) : (
                      <span key={i}>{s.text}</span>
                    ),
                  )}
                </p>
              </li>
            ))}
          </ol>
        )}
        {owner && team.shares.length === 0 && <p className="ib-help">{t('shareFirst')}</p>}
        <form
          className="ib-team-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <CommentField value={text} onChange={setText} people={team.mentionable.map(asMentionable)} onSubmit={() => void send()} label={t('commentLabel')} placeholder={t('commentPlaceholder')} />
          <div className="ib-row">
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy || !text.trim()} data-testid="inbox-team-send">
              {t('send')}
            </button>
            <span className="ib-dim">{t('sendKeys')}</span>
          </div>
        </form>
      </section>

      <ConfirmDialog
        open={!!removing}
        title={owner ? t('unshareTitle', { name: removing ? name(removing) : '' }) : t('leaveTitle')}
        body={owner ? t('unshareBody') : t('leaveBody')}
        confirmLabel={owner ? t('unshareConfirm') : t('leave')}
        cancelLabel={t('cancel')}
        danger
        onConfirm={() => removing && void unshare(removing)}
        onCancel={() => setRemoving(null)}
      />
    </div>
  );
}

/** El campo del comentario: @ sugiere a quienes tienen acceso (flechas, Enter o Tab elige, Esc cierra). Cmd+Enter manda. */
function CommentField({
  value,
  onChange,
  people,
  onSubmit,
  label,
  placeholder,
}: {
  value: string;
  onChange: (v: string) => void;
  people: Mentionable[];
  onSubmit: () => void;
  label: string;
  placeholder: string;
}) {
  const t = useTranslations('inbox.team');
  const uid = useId();
  const ref = useRef<HTMLTextAreaElement>(null);
  const [query, setQuery] = useState<{ query: string; start: number } | null>(null);
  const [active, setActive] = useState(0);
  const suggestions = query && people.length ? mentionSuggestions(query.query, people) : [];
  const open = suggestions.length > 0;

  // Al mandar, el comentario nuevo entra arriba y corre el campo hacia abajo: a 390 quedaba cortado por el borde de
  // la pantalla (y sin el botón de dictar, que solo se muestra con el campo a la vista). Sigue a la vista con el foco.
  const prevValue = useRef(value);
  useEffect(() => {
    const was = prevValue.current;
    prevValue.current = value;
    const el = ref.current;
    if (was && !value && el && document.activeElement === el) el.scrollIntoView({ block: 'nearest' });
  }, [value]);

  const refresh =(text: string, caret: number) => {
    setQuery(mentionQueryAt(text, caret));
    setActive(0);
  };

  const pick = (p: Mentionable) => {
    const el = ref.current;
    if (!el || !query) return;
    const caret = el.selectionStart ?? value.length;
    const insert = `${mentionText(p)} `;
    onChange(value.slice(0, query.start) + insert + value.slice(caret));
    setQuery(null);
    const pos = query.start + insert.length;
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(pos, pos);
    });
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (open) {
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        const n = suggestions.length;
        setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % n : (i - 1 + n) % n));
        return;
      }
      if (e.key === 'Enter' || e.key === 'Tab') {
        e.preventDefault();
        pick(suggestions[Math.min(active, suggestions.length - 1)]);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setQuery(null);
        return;
      }
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault();
      onSubmit();
    }
  };

  return (
    <div className="ib-team-field">
      <label className="sr-only" htmlFor={`${uid}-c`}>
        {label}
      </label>
      <textarea
        ref={ref}
        id={`${uid}-c`}
        className="textarea"
        rows={3}
        maxLength={4000}
        value={value}
        placeholder={placeholder}
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? `${uid}-l` : undefined}
        aria-autocomplete="list"
        aria-activedescendant={open ? `${uid}-${active}` : undefined}
        data-testid="inbox-team-input"
        // El botón de dictar va dentro del campo: afuera caía sobre el último comentario (arriba) o sobre la lista
        // de @menciones, que se abre en esa misma esquina (components/voice/DictationHost.tsx).
        data-vc-inset=""
        onChange={(e) => {
          onChange(e.target.value);
          refresh(e.target.value, e.target.selectionStart ?? e.target.value.length);
        }}
        onKeyDown={onKeyDown}
        onClick={(e) => refresh(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
        onBlur={() => setTimeout(() => setQuery(null), 120)}
      />
      {open && (
        <ul className="ib-team-suggest" role="listbox" id={`${uid}-l`} aria-label={t('mentionList')} data-testid="inbox-team-suggest">
          {suggestions.map((p, i) => (
            <li
              key={p.id}
              id={`${uid}-${i}`}
              role="option"
              aria-selected={i === active}
              className={i === active ? 'is-active' : undefined}
              onMouseDown={(e) => {
                e.preventDefault();
                pick(p);
              }}
            >
              <span className="ib-team-name">{p.name || p.email}</span>
              {p.name && <span className="ib-dim ib-team-mail">{p.email}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
