'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useSearchParams } from 'next/navigation';
import { Link } from '@/i18n/navigation';
import EmptyState from '@/components/ui/EmptyState';
import LocalText from '@/components/ui/LocalText';
import type { PulseItem } from '@/lib/track-pulse';
import { PULSE_TABS, parsePulseTab, type PulseTab } from '@/lib/track-pulse-tabs';
import { MarkdownView } from '../MarkdownView';
import { HealthDot, LoadingRows, fmtWhen, initialsOf } from './shared';
import { Reactions, updateAuthor } from './PlanUpdates';
import TrackIcon from '../TrackIcon';
import { speakableMarkdown } from '@/lib/track-pulse-speech';
import { usePulseSpeech } from './usePulseSpeech';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import PulseFeedDialog, { type PulseFeedChoices, type PulseFeedValue } from './PulseFeedDialog';

interface Feed extends PulseFeedValue {
  id: string;
}

/** Clave de una pestaña: una de las tres, o `feed:<id>` para un feed propio. */
type TabKey = PulseTab | `feed:${string}`;

const TABS = PULSE_TABS;

const EMPTY: Record<PulseTab, { title: string; body: string }> = {
  for_me: { title: 'pulse.emptyMine', body: 'pulse.emptyMineBody' },
  popular: { title: 'pulse.emptyPopular', body: 'pulse.emptyPopularBody' },
  all: { title: 'pulse.emptyAll', body: 'pulse.emptyAllBody' },
};

function previousProgress(meta: string): number | null {
  try {
    const m = JSON.parse(meta) as { previousProgress?: unknown };
    return typeof m.previousProgress === 'number' ? m.previousProgress : null;
  } catch {
    return null;
  }
}

/**
 * Updates (Pulse de Linear): los updates de projects e initiatives del
 * workspace en un solo feed: "Para mí", "Populares" (con reacciones o
 * comentarios en los últimos 30 días) o "Recientes", con "Cargar más". Las
 * reacciones de los updates de projects se ponen desde el feed. "Escuchar"
 * lee en voz alta los updates cargados (el Play del Pulse de Linear). Los
 * feeds propios (los custom feeds de Linear) van como pestañas después de las
 * tres: se crean con "+", y se editan o borran con su pestaña abierta.
 */
export default function UpdatesFeed() {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const sp = useSearchParams();
  const [tab, setTab] = useState<PulseTab>(() => parsePulseTab(sp.get('tab')));
  const [feedId, setFeedId] = useState<string | null>(() => sp.get('feed'));
  const [feeds, setFeeds] = useState<Feed[]>([]);
  const [choices, setChoices] = useState<PulseFeedChoices | null>(null);
  const [dialog, setDialog] = useState<{ open: boolean; feed: Feed | null }>({ open: false, feed: null });
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [me, setMe] = useState('');
  const [items, setItems] = useState<PulseItem[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const tabRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const seq = useRef(0);
  const speech = usePulseSpeech(locale);
  const { stop: stopSpeech } = speech;

  const load = useCallback(
    async (before: string | null) => {
      const mine = ++seq.current;
      const q = new URLSearchParams(feedId ? { feed: feedId } : { tab });
      if (before) q.set('before', before);
      const res = await fetch(`/api/track/updates?${q}`).catch(() => null);
      if (mine !== seq.current) return;
      if (!res?.ok) {
        // Un feed que ya no existe (borrado en otra pestaña): vuelve a "Para mí".
        if (feedId && res?.status === 404) {
          selectRef.current('for_me');
          return;
        }
        setError(true);
        return;
      }
      const data = (await res.json()) as { items: PulseItem[]; nextBefore: string | null; me?: string };
      if (mine !== seq.current) return;
      setError(false);
      if (data.me) setMe(data.me);
      setItems((cur) => (before ? [...(cur ?? []), ...data.items] : data.items));
      setNext(data.nextBefore);
    },
    [tab, feedId],
  );

  // Los feeds propios de la persona en este workspace.
  useEffect(() => {
    let alive = true;
    void fetch('/api/track/pulse-feeds')
      .then((res) => (res.ok ? (res.json() as Promise<{ feeds: Feed[] }>) : null))
      .then((data) => {
        if (alive && data) setFeeds(data.feeds);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    stopSpeech();
    setItems(null);
    setNext(null);
    void load(null);
  }, [load, stopSpeech]);

  const keyOf = (u: PulseItem) => `${u.kind}-${u.id}`;
  const listen = () => {
    if (speech.speaking) {
      speech.stop();
      return;
    }
    speech.start(
      (items ?? []).map((u) => ({
        key: keyOf(u),
        text: t('pulse.listen.item', {
          kind: t(`pulse.kind.${u.kind}`),
          name: u.parent_name,
          health: t(`health.${u.health}`),
          author: updateAuthor(u),
          body: speakableMarkdown(u.body),
        }),
      })),
    );
  };

  // El que suena queda a la vista.
  useEffect(() => {
    if (!speech.speaking) return;
    document.querySelector(`[data-pulse-key="${speech.speaking}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [speech.speaking]);

  // La pestaña (o el feed) va en la URL (se comparte y sobrevive a recargar) sin navegar.
  const select = (k: TabKey) => {
    const feed = k.startsWith('feed:') ? k.slice(5) : null;
    if (feed) setFeedId(feed);
    else {
      setFeedId(null);
      setTab(k as PulseTab);
    }
    const url = new URL(window.location.href);
    url.searchParams.delete('feed');
    url.searchParams.delete('tab');
    if (feed) url.searchParams.set('feed', feed);
    else if (k !== 'for_me') url.searchParams.set('tab', k);
    window.history.replaceState(window.history.state, '', url);
  };
  const selectRef = useRef(select);
  selectRef.current = select;

  const keys: TabKey[] = [...TABS, ...feeds.map((f) => `feed:${f.id}` as const)];
  const current: TabKey = feedId ? `feed:${feedId}` : tab;
  const activeFeed = feedId ? (feeds.find((f) => f.id === feedId) ?? null) : null;

  // La pestaña elegida (un feed abierto desde la URL, en el teléfono) se ve entera en la tira de pestañas.
  const hasCurrentTab = current.startsWith('feed:') ? !!activeFeed : true;
  useEffect(() => {
    if (hasCurrentTab) tabRefs.current[current]?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [current, hasCurrentTab]);

  const onTabKey = (e: React.KeyboardEvent, i: number) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    e.preventDefault();
    const k = keys[(i + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length];
    select(k);
    tabRefs.current[k]?.focus();
  };

  const openDialog = (feed: Feed | null) => {
    setDialog({ open: true, feed });
    if (!choices) {
      void fetch('/api/track/pulse-feeds?options=1')
        .then((res) => (res.ok ? (res.json() as Promise<{ options: PulseFeedChoices }>) : null))
        .then((data) => setChoices(data?.options ?? { teams: [], plans: [], initiatives: [] }))
        .catch(() => setChoices({ teams: [], plans: [], initiatives: [] }));
    }
  };

  const saveFeed = async (value: PulseFeedValue): Promise<string | void> => {
    const editing = dialog.feed;
    const res = await fetch(editing ? `/api/track/pulse-feeds/${encodeURIComponent(editing.id)}` : '/api/track/pulse-feeds', {
      method: editing ? 'PATCH' : 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(value),
    }).catch(() => null);
    if (!res?.ok) {
      const code = ((await res?.json().catch(() => null)) as { error?: string } | null)?.error;
      return t(code === 'too_many' ? 'pulse.feeds.tooMany' : 'pulse.feeds.saveError');
    }
    const { feed } = (await res.json()) as { feed: Feed };
    setFeeds((cur) => (editing ? cur.map((f) => (f.id === feed.id ? feed : f)) : [...cur, feed]));
    setDialog({ open: false, feed: null });
    if (editing && feedId === feed.id) {
      // Mismo feed con otras fuentes: se vuelve a leer.
      setItems(null);
      void load(null);
    } else select(`feed:${feed.id}`);
  };

  const removeFeed = async () => {
    if (!activeFeed || deleting) return;
    setDeleting(true);
    const res = await fetch(`/api/track/pulse-feeds/${encodeURIComponent(activeFeed.id)}`, { method: 'DELETE' }).catch(() => null);
    setDeleting(false);
    setConfirmDelete(false);
    if (!res?.ok && res?.status !== 404) return;
    setFeeds((cur) => cur.filter((f) => f.id !== activeFeed.id));
    select('for_me');
  };

  const more = async () => {
    if (!next || loadingMore) return;
    setLoadingMore(true);
    await load(next);
    setLoadingMore(false);
  };

  return (
    <div className="tp-pulse" data-testid="tp-pulse">
      <div className="tp-pulse-bar">
        <div className="ui-tabs" role="tablist" aria-label={t('pulse.title')}>
          {keys.map((k, i) => {
            const feed = k.startsWith('feed:') ? feeds.find((f) => `feed:${f.id}` === k) : null;
            const domId = feed ? `tp-pulse-tab-feed-${feed.id}` : `tp-pulse-tab-${k}`;
            return (
              <button
                key={k}
                ref={(el) => {
                  tabRefs.current[k] = el;
                }}
                type="button"
                role="tab"
                className="ui-tab"
                id={domId}
                aria-selected={current === k}
                aria-controls="tp-pulse-panel"
                tabIndex={current === k ? 0 : -1}
                onClick={() => select(k)}
                onKeyDown={(e) => onTabKey(e, i)}
                data-testid={feed ? 'tp-pulse-feed-tab' : `tp-pulse-tab-${k}`}
                data-feed-id={feed?.id}
                title={feed ? feed.name : undefined}
              >
                {/* El texto en su propio span: en un botón inline-flex el ellipsis no se aplica al texto suelto. */}
                <span className="tp-pulse-tab-label">{feed ? feed.name : t(`pulse.tabs.${k}`)}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          className="btn btn-ghost btn-sm tp-pulse-new-feed"
          onClick={() => openDialog(null)}
          aria-label={t('pulse.feeds.new')}
          title={t('pulse.feeds.new')}
          data-testid="tp-pulse-new-feed"
        >
          <TrackIcon name="plus" />
        </button>
        {speech.supported && (
          <button
            type="button"
            className="btn btn-sm tp-pulse-listen"
            onClick={listen}
            disabled={!items?.length}
            aria-pressed={speech.speaking !== null}
            title={t('pulse.listen.hint')}
            data-testid="tp-pulse-listen"
          >
            <TrackIcon name={speech.speaking ? 'stop' : 'speaker'} />
            {t(speech.speaking ? 'pulse.listen.stop' : 'pulse.listen.play')}
          </button>
        )}
      </div>
      {activeFeed && (
        <div className="tp-pulse-feed-bar" data-testid="tp-pulse-feed-bar">
          <span className="ui-help tp-pulse-feed-summary">
            {(['teams', 'plans', 'initiatives'] as const)
              .filter((g) => activeFeed[g].length > 0)
              .map((g) => t(`pulse.feeds.count.${g}`, { n: activeFeed[g].length }))
              .join(' · ')}
          </span>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => openDialog(activeFeed)} data-testid="tp-pulse-feed-edit">
            {t('pulse.feeds.edit')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(true)} data-testid="tp-pulse-feed-delete">
            {t('pulse.feeds.delete')}
          </button>
        </div>
      )}
      <div role="tabpanel" id="tp-pulse-panel" aria-labelledby={activeFeed ? `tp-pulse-tab-feed-${activeFeed.id}` : `tp-pulse-tab-${tab}`}>
        {error && items === null ? (
          <EmptyState
            quiet
            title={t('pulse.error')}
            action={
              <button type="button" className="btn btn-sm" onClick={() => void load(null)}>
                {t('common.retry')}
              </button>
            }
          />
        ) : items === null ? (
          <LoadingRows rows={3} />
        ) : items.length === 0 && feedId ? (
          <EmptyState
            quiet
            title={t('pulse.feeds.empty')}
            body={t('pulse.feeds.emptyBody')}
            action={
              activeFeed ? (
                <button type="button" className="btn btn-sm" onClick={() => openDialog(activeFeed)}>
                  {t('pulse.feeds.edit')}
                </button>
              ) : undefined
            }
          />
        ) : items.length === 0 ? (
          <EmptyState
            quiet
            title={t(EMPTY[tab].title)}
            body={t(EMPTY[tab].body)}
            action={
              tab !== 'all' ? (
                <button type="button" className="btn btn-sm" onClick={() => select('all')}>
                  {t('pulse.seeAll')}
                </button>
              ) : (
                <Link className="btn btn-sm" href="/app/track/projects">
                  {t('pulse.goProjects')}
                </Link>
              )
            }
          />
        ) : (
          <>
            <ol className="tp-feed tp-pulse-feed" data-testid="tp-pulse-feed">
              {items.map((u) => {
                const name = updateAuthor(u);
                const href = u.kind === 'project' ? `/app/track/projects/${u.parent_id}?tab=updates` : `/app/track/initiatives/${u.parent_id}`;
                const prev = u.kind === 'project' ? previousProgress(u.meta) : null;
                return (
                  <li
                    key={keyOf(u)}
                    className={`tp-card tp-update tp-pulse-item${speech.speaking === keyOf(u) ? ' is-speaking' : ''}`}
                    data-testid="tp-pulse-item"
                    data-kind={u.kind}
                    data-pulse-key={keyOf(u)}
                    data-speaking={speech.speaking === keyOf(u) || undefined}
                    aria-current={speech.speaking === keyOf(u) || undefined}
                  >
                    <div className="tp-pulse-parent">
                      <span className="ui-help">{t(`pulse.kind.${u.kind}`)}</span>
                      <Link href={href} className="tp-pulse-parent-link" data-testid="tp-pulse-parent">
                        {u.parent_name}
                      </Link>
                    </div>
                    <div className="tp-update-head">
                      <HealthDot health={u.health} label={t(`health.${u.health}`)} />
                      <span className="tp-update-author">
                        <span className="track-avatar" aria-hidden>
                          {initialsOf(name)}
                        </span>
                        {name}
                      </span>
                      <time className="ui-help" dateTime={u.created_at}>
                        <LocalText>{fmtWhen(u.created_at, locale)}</LocalText>
                        {u.updated_at ? ` · ${t('updates.edited')}` : ''}
                      </time>
                    </div>
                    {u.body && <MarkdownView source={u.body} className="tp-update-body tp-pulse-body" />}
                    {u.kind === 'project' && me && (
                      <Reactions
                        updateId={u.id}
                        targetId={u.id}
                        reactions={u.reactions ?? []}
                        me={me}
                        onChange={(all) =>
                          setItems((cur) =>
                            (cur ?? []).map((x) =>
                              x.kind === 'project' && x.id === u.id
                                ? { ...x, reactions: all.filter((r) => r.target_id === u.id), reaction_count: all.length }
                                : x,
                            ),
                          )
                        }
                      />
                    )}
                    {(u.progress !== null || u.comment_count > 0) && (
                      <p className="ui-help tp-pulse-foot">
                        {u.progress !== null &&
                          (prev !== null && Math.abs(prev - u.progress) > 2
                            ? t('updates.progressChange', { from: prev, to: u.progress })
                            : t('updates.progressNow', { value: u.progress }))}
                        {u.progress !== null && u.comment_count > 0 && ' · '}
                        {u.comment_count > 0 && (
                          <Link href={href} className="tp-pulse-comments">
                            {t('pulse.comments', { count: u.comment_count })}
                          </Link>
                        )}
                      </p>
                    )}
                  </li>
                );
              })}
            </ol>
            {next && (
              <div className="tp-pulse-more">
                <button type="button" className="btn btn-sm" onClick={() => void more()} aria-busy={loadingMore || undefined} data-testid="tp-pulse-more">
                  {t('pulse.more')}
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <PulseFeedDialog open={dialog.open} initial={dialog.feed} choices={choices} onClose={() => setDialog({ open: false, feed: null })} onSave={saveFeed} />
      <ConfirmDialog
        open={confirmDelete}
        title={t('pulse.feeds.deleteTitle', { name: activeFeed?.name ?? '' })}
        body={t('pulse.feeds.deleteBody')}
        confirmLabel={t('pulse.feeds.delete')}
        cancelLabel={t('pulse.feeds.cancel')}
        danger
        busy={deleting}
        onConfirm={() => void removeFeed()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
