'use client';

import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react';
import { useTranslations } from 'next-intl';
import { toggleVote, withMyVote, type PollDto, type PollVote } from '@/lib/groups-polls';
import { phoneLabel } from '@/components/inbox/wa/util';
import { CheckIcon, ClockIcon, PollIcon } from './icons';

/**
 * La encuesta en la burbuja, en Lines y en Inbox, como en WhatsApp: cada
 * opción con su cantidad de votos y su barra, tocar una vota (con una sola
 * respuesta la cambia o la saca; con varias, suma o saca esa), y "Ver votos"
 * despliega quién votó cada una. El voto propio se ve al instante y vuelve
 * atrás si no salió (`onVote` devuelve false; quien llama muestra el error).
 * Sin `canVote` las opciones quedan deshabilitadas con el motivo debajo.
 */
export default function PollCard({
  poll,
  canVote,
  reason,
  onVote,
  className = '',
}: {
  poll: PollDto;
  canVote: boolean;
  /** Por qué no se puede votar (solo si el motivo es de la línea o la cuenta); sin texto, solo deshabilitado. */
  reason?: string;
  onVote?: (options: string[]) => Promise<boolean>;
  className?: string;
}) {
  const t = useTranslations('groups');
  const uid = useId();
  const [local, setLocal] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const toggleRef = useRef<HTMLButtonElement>(null);
  // Lo que llega del servidor después de votar (la respuesta o el aviso en vivo) reemplaza a lo provisorio.
  const settled = useRef(false);
  const latest = useRef(poll);
  latest.current = poll;
  useEffect(() => {
    if (settled.current) {
      settled.current = false;
      setLocal(null);
    }
  }, [poll]);

  const shown = local ? withMyVote(poll, local) : poll;
  const mine = shown.mine ?? [];
  const enabled = canVote && Boolean(onVote);
  const max = Math.max(1, shown.voters);
  const votes = shown.votes ?? [];

  // Un voto a la vez: lo que se toca mientras sale otro (varias opciones seguidas) sale apenas termina, con la
  // última elección. Así ningún toque se pierde y los votos llegan a WhatsApp en orden.
  const choice = useRef<string[] | null>(null);
  const inflight = useRef(false);
  const queued = useRef<string[] | null>(null);
  async function send(next: string[]) {
    if (!onVote) return;
    inflight.current = true;
    setBusy(true);
    const before = latest.current;
    const ok = await onVote(next).catch(() => false);
    const again = queued.current;
    queued.current = null;
    if (ok && again) return void send(again);
    inflight.current = false;
    setBusy(false);
    choice.current = null;
    // Salió: si la encuesta ya llegó actualizada, queda esa; si no, la que llegue reemplaza a lo provisorio. Si no
    // salió, vuelve a lo que dice el servidor.
    if (ok && latest.current === before) settled.current = true;
    else setLocal(null);
  }
  function pick(option: string) {
    if (!enabled) return;
    const next = toggleVote(poll, choice.current ?? mine, option);
    choice.current = next;
    setLocal(next);
    if (inflight.current) queued.current = next;
    else void send(next);
  }
  // Flechas: de una opción a la otra (como un grupo de radios).
  function moveFocus(e: KeyboardEvent<HTMLElement>) {
    const dir = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
    if (!dir) return;
    const opts = [...e.currentTarget.querySelectorAll<HTMLButtonElement>('.wa-poll-opt')];
    const at = opts.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0) return;
    e.preventDefault();
    opts[(at + dir + opts.length) % opts.length]?.focus();
  }

  function closeOnEsc(e: KeyboardEvent<HTMLElement>) {
    if (e.key !== 'Escape' || !open) return;
    // Solo cierra la lista: el Esc del chat (volver a la lista de chats) no corre.
    e.preventDefault();
    e.stopPropagation();
    setOpen(false);
    toggleRef.current?.focus();
  }

  const who = (v: PollVote) => (v.me ? t('polls.you') : v.name || phoneLabel(v.phone) || t('polls.someone'));
  const listId = `${uid}-opts`;
  const reasonId = `${uid}-why`;
  const votesId = `${uid}-votes`;

  return (
    <div className={`wa-poll ${className}`.trim()} role="group" aria-label={t('polls.aria', { question: poll.question })} aria-busy={busy || undefined} data-testid="wa-poll" onKeyDown={closeOnEsc}>
      <p className="wa-poll-q">
        <PollIcon size={16} />
        <strong>{poll.question}</strong>
      </p>
      <p className="wa-poll-hint">{poll.multi ? t('polls.selectMany') : t('polls.selectOne')}</p>
      <div
        id={listId}
        className="wa-poll-options"
        role={poll.multi ? 'group' : 'radiogroup'}
        aria-label={poll.question}
        aria-describedby={!enabled && reason ? reasonId : undefined}
        onKeyDown={moveFocus}
      >
        {shown.results.map((r) => {
          const on = mine.includes(r.option);
          return (
            <button
              key={r.option}
              type="button"
              role={poll.multi ? 'checkbox' : 'radio'}
              aria-checked={on}
              aria-disabled={!enabled || undefined}
              aria-label={`${r.option}, ${t('polls.voteCount', { n: r.votes })}`}
              className={`wa-poll-opt${on ? ' is-on' : ''}`}
              onClick={() => void pick(r.option)}
            >
              <span className={`wa-poll-mark${poll.multi ? ' is-multi' : ''}`} aria-hidden="true">
                {on && <CheckIcon size={12} />}
              </span>
              <span className="wa-poll-body">
                <span className="wa-poll-row">
                  <span className="wa-poll-label">{r.option}</span>
                  <span className="wa-poll-count num" aria-hidden="true">
                    {r.votes}
                  </span>
                </span>
                {/* Como WhatsApp: cada barra es la parte de quienes votaron (la más votada no siempre llena la barra). */}
                <span className="wa-poll-bar" aria-hidden="true">
                  <i style={{ width: `${(r.votes / max) * 100}%` }} />
                </span>
              </span>
            </button>
          );
        })}
      </div>
      {!enabled && reason && (
        <p id={reasonId} className="wa-poll-why" data-testid="wa-poll-why">
          {reason}
        </p>
      )}
      <div className="wa-poll-foot">
        <span className="wa-poll-total">
          {t('polls.voters', { n: shown.voters })}
          {poll.multi ? ` · ${t('polls.multiShort')}` : ''}
        </span>
        {votes.length > 0 && (
          <button ref={toggleRef} type="button" className="wa-poll-more" aria-expanded={open} aria-controls={votesId} onClick={() => setOpen((v) => !v)}>
            {open ? t('polls.hideVotes') : t('polls.viewVotes')}
          </button>
        )}
      </div>
      {open && votes.length > 0 && (
        <div id={votesId} className="wa-poll-votes" tabIndex={-1} aria-label={t('polls.votesTitle')} role="region">
          {shown.results
            .filter((r) => r.votes > 0)
            .map((r) => (
              <section key={r.option} className="wa-poll-who">
                <h4>
                  <span>{r.option}</span>
                  <span className="num">{t('polls.voteCount', { n: r.votes })}</span>
                </h4>
                <ul>
                  {votes
                    .filter((v) => v.options.includes(r.option))
                    .map((v, i) => (
                      <li key={`${v.me ? 'me' : v.phone || v.name}-${i}`} className={v.me ? 'is-me' : undefined}>
                        <span className="wa-poll-who-name">{who(v)}</span>
                        {v.me && v.pending && (
                          <span className="wa-poll-pending">
                            <ClockIcon size={12} />
                            {t('polls.sending')}
                          </span>
                        )}
                      </li>
                    ))}
                </ul>
              </section>
            ))}
        </div>
      )}
    </div>
  );
}
