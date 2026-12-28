'use client';

import { useCallback, useEffect, useState } from 'react';
import type { TrackSavedView } from '@/lib/track-ux';
import type { viewPayload } from '@/lib/track-issue-list';
import { pushNotice } from './trackUndo';

/**
 * De dónde salen las vistas guardadas de una lista: las de un team
 * (track_issue_views, se comparten y van a favoritas) o las de cualquier otra
 * lista (track_list_views: personales o compartidas con el workspace).
 */
export type ListViewsSource = { kind: 'team'; projectId: string } | { kind: 'personal'; key: string };

type Payload = ReturnType<typeof viewPayload>;

async function api<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, init);
  if (!res.ok) throw new Error(`api ${res.status}`);
  return (await res.json()) as T;
}

const json = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

/** El sidebar muestra las favoritas: se entera sin recargar. */
const announce = () => window.dispatchEvent(new Event('zs:track-views-changed'));

export interface ListViews {
  views: TrackSavedView[];
  /** Ya se sabe qué vistas hay (las de un team vienen del server). */
  ready: boolean;
  /** Se pueden compartir: las de un team con el team, las de otras listas con el workspace (My issues no). */
  shareable: boolean;
  create: (name: string, shared: boolean, payload: Payload) => Promise<TrackSavedView>;
  update: (id: string, payload: Payload) => Promise<void>;
  rename: (id: string, name: string) => Promise<void>;
  remove: (id: string) => Promise<void>;
  setDefault: (id: string) => Promise<void>;
  setShared: (id: string, shared: boolean) => Promise<void>;
  setFavorite: (id: string, favorite: boolean) => Promise<void>;
}

export function useListViews(source: ListViewsSource | null, userId: string, initial?: TrackSavedView[], messages?: { saved: string; sharedOn: string; sharedOff: string }): ListViews {
  const [views, setViews] = useState<TrackSavedView[]>(initial ?? []);
  const [ready, setReady] = useState(Boolean(initial) || !source);
  const [listShareable, setListShareable] = useState(false);
  const key = source ? (source.kind === 'team' ? `team:${source.projectId}` : `personal:${source.key}`) : '';

  useEffect(() => {
    if (!source || initial) return;
    let alive = true;
    const url = source.kind === 'team' ? `/api/track/projects/${source.projectId}/views` : `/api/track/list-views?key=${encodeURIComponent(source.key)}`;
    void api<{ rows: TrackSavedView[]; shareable?: boolean }>(url)
      .then((d) => {
        if (!alive) return;
        setViews(d.rows);
        setListShareable(Boolean(d.shareable));
      })
      .catch(() => undefined)
      .finally(() => alive && setReady(true));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const replace = (v: TrackSavedView) => setViews((prev) => prev.map((x) => (x.id === v.id ? v : x)));
  const team = source?.kind === 'team';

  const create = useCallback(
    async (name: string, shared: boolean, payload: Payload) => {
      if (!source) throw new Error('no source');
      const created =
        source.kind === 'team'
          ? await api<TrackSavedView>(`/api/track/projects/${source.projectId}/views`, json('POST', { name, shared, ...payload }))
          : await api<TrackSavedView>('/api/track/list-views', json('POST', { key: source.key, name, shared, ...payload }));
      setViews((prev) => [...prev, created]);
      return created;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [key],
  );

  const update = async (id: string, payload: Payload) => {
    replace(team ? await api<TrackSavedView>(`/api/track/views/${id}`, json('PATCH', payload)) : await api<TrackSavedView>('/api/track/list-views', json('PATCH', { id, ...payload })));
    if (messages) pushNotice(messages.saved);
  };
  const rename = async (id: string, name: string) => {
    replace(team ? await api<TrackSavedView>(`/api/track/views/${id}`, json('PATCH', { name })) : await api<TrackSavedView>('/api/track/list-views', json('PATCH', { id, name })));
    if (team) announce();
  };
  const remove = async (id: string) => {
    if (team) await api(`/api/track/views/${id}`, { method: 'DELETE' });
    else await api(`/api/track/list-views?id=${encodeURIComponent(id)}`, { method: 'DELETE' });
    setViews((prev) => prev.filter((v) => v.id !== id));
    if (team) announce();
  };
  const setDefault = async (id: string) => {
    await api<TrackSavedView>(`/api/track/views/${id}/default`, { method: 'POST' });
    setViews((prev) => prev.map((v) => ({ ...v, is_default: v.user_id === userId && v.id === id })));
  };
  const setShared = async (id: string, shared: boolean) => {
    replace(
      team
        ? await api<TrackSavedView>(`/api/track/views/${id}`, json('PATCH', { shared }))
        : await api<TrackSavedView>('/api/track/list-views', json('PATCH', { id, shared })),
    );
    if (messages) pushNotice(shared ? messages.sharedOn : messages.sharedOff);
  };
  const setFavorite = async (id: string, favorite: boolean) => {
    replace(await api<TrackSavedView>(`/api/track/views/${id}/favorite`, json('POST', { favorite })));
    announce();
  };

  return { views, ready, shareable: team || listShareable, create, update, rename, remove, setDefault, setShared, setFavorite };
}

export type ViewSubscriptionKind = 'team' | 'list';

export interface ViewSubscriptions {
  isSubscribed: (id: string) => boolean;
  /** Suscribirse o dejar de seguir (aviso en el Inbox cuando un issue entra a la vista). */
  toggle: (id: string, subscribed: boolean, name: string) => Promise<void>;
  /** El aviso de esa vista también por DM de Slack. */
  isSlack: (id: string) => boolean;
  toggleSlack: (id: string, slack: boolean, name: string) => Promise<void>;
}

interface SubscriptionMessages {
  on: (name: string) => string;
  off: (name: string) => string;
  error: string;
  slackOn: (name: string) => string;
  slackOff: (name: string) => string;
  /** Prendido, pero la persona todavía no tiene los DMs de Slack listos: va a Ajustes › Avisos. */
  slackSetup: string;
}

/**
 * Vistas que la persona sigue (lib/track-view-subscriptions): se piden una vez
 * y el botón cambia al instante; si el servidor dice que no, vuelve atrás.
 */
export function useViewSubscriptions(
  kind: ViewSubscriptionKind | null,
  messages: SubscriptionMessages,
): ViewSubscriptions {
  const [ids, setIds] = useState<Set<string>>(() => new Set());
  const [slackIds, setSlackIds] = useState<Set<string>>(() => new Set());
  const [slackReady, setSlackReady] = useState(true);

  useEffect(() => {
    if (!kind) return;
    let alive = true;
    void api<{ rows: Array<{ kind: string; viewId: string; slack?: boolean }>; slackReady?: boolean }>('/api/track/view-subscriptions')
      .then((d) => {
        if (!alive) return;
        const mine = d.rows.filter((r) => r.kind === kind);
        setIds(new Set(mine.map((r) => r.viewId)));
        setSlackIds(new Set(mine.filter((r) => r.slack).map((r) => r.viewId)));
        setSlackReady(d.slackReady !== false);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [kind]);

  const flip = (setter: typeof setIds) => (id: string, on: boolean) =>
    setter((prev) => {
      const next = new Set(prev);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  const set = flip(setIds);
  const setSlack = flip(setSlackIds);

  const toggle = async (id: string, subscribed: boolean, name: string) => {
    if (!kind) return;
    set(id, subscribed);
    try {
      await api('/api/track/view-subscriptions', json('POST', { kind, viewId: id, subscribed }));
      if (!subscribed) setSlack(id, false);
      pushNotice(subscribed ? messages.on(name) : messages.off(name));
    } catch {
      set(id, !subscribed);
      pushNotice(messages.error);
    }
  };

  const toggleSlack = async (id: string, slack: boolean, name: string) => {
    if (!kind) return;
    setSlack(id, slack);
    try {
      await api('/api/track/view-subscriptions', json('POST', { kind, viewId: id, subscribed: true, slack }));
      pushNotice(!slack ? messages.slackOff(name) : slackReady ? messages.slackOn(name) : messages.slackSetup);
    } catch {
      setSlack(id, !slack);
      pushNotice(messages.error);
    }
  };

  return { isSubscribed: (id) => ids.has(id), toggle, isSlack: (id) => slackIds.has(id), toggleSlack };
}

/** El canal de Slack de una vista (lib/track-view-slack-channels). */
export interface ViewChannelInfo {
  channelId: string;
  channelName: string;
}

export interface ViewChannels {
  /** Slack conectado al workspace: si no, la opción va deshabilitada con un link a conectarlo. */
  connected: boolean;
  /** Admin del workspace: elige el canal de cualquier vista que ve, no solo de las suyas. */
  admin: boolean;
  channelOf: (id: string) => ViewChannelInfo | null;
  /** Canales que se pueden elegir (se piden al abrir el panel); null mientras cargan; [] si falló o no hay. */
  options: Array<{ id: string; name: string }> | null;
  loadOptions: () => void;
  setChannel: (id: string, channelId: string, name: string) => Promise<void>;
  removeChannel: (id: string, name: string) => Promise<void>;
}

interface ChannelMessages {
  set: (view: string, channel: string) => string;
  removed: (view: string) => string;
  error: string;
  privateTeam: string;
}

/**
 * El canal de Slack de cada vista guardada (como Linear): cuando entra un issue
 * nuevo a la vista, se publica ahí. Lo elige el dueño de la vista o un admin.
 */
export function useViewChannels(kind: ViewSubscriptionKind | null, locale: string, messages: ChannelMessages): ViewChannels {
  const [connected, setConnected] = useState(false);
  const [admin, setAdmin] = useState(false);
  const [byView, setByView] = useState<Map<string, ViewChannelInfo>>(() => new Map());
  const [options, setOptions] = useState<Array<{ id: string; name: string }> | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!kind) return;
    let alive = true;
    void api<{ connected: boolean; admin: boolean; rows: Array<{ kind: string; viewId: string; channelId: string; channelName: string }> }>('/api/track/view-channels')
      .then((d) => {
        if (!alive) return;
        setConnected(d.connected);
        setAdmin(d.admin);
        setByView(new Map(d.rows.filter((r) => r.kind === kind).map((r) => [r.viewId, { channelId: r.channelId, channelName: r.channelName }])));
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [kind]);

  const loadOptions = useCallback(() => {
    if (!connected || options || loading) return;
    setLoading(true);
    void api<{ channels: Array<{ id: string; name: string }> }>('/api/track/view-channels?options=1')
      .then((d) => setOptions(d.channels))
      .catch(() => setOptions([]))
      .finally(() => setLoading(false));
  }, [connected, options, loading]);

  const put = (id: string, info: ViewChannelInfo | null) =>
    setByView((prev) => {
      const next = new Map(prev);
      if (info) next.set(id, info);
      else next.delete(id);
      return next;
    });

  const setChannel = async (id: string, channelId: string, name: string) => {
    if (!kind) return;
    try {
      const res = await fetch('/api/track/view-channels', json('POST', { kind, viewId: id, channelId, locale }));
      const d = (await res.json().catch(() => null)) as { error?: string; channelId?: string; channelName?: string } | null;
      if (!res.ok || !d?.channelId) {
        pushNotice(d?.error === 'private_team' ? messages.privateTeam : messages.error);
        return;
      }
      put(id, { channelId: d.channelId, channelName: d.channelName ?? '' });
      pushNotice(messages.set(name, d.channelName || d.channelId));
    } catch {
      pushNotice(messages.error);
    }
  };

  const removeChannel = async (id: string, name: string) => {
    if (!kind) return;
    const prev = byView.get(id) ?? null;
    put(id, null);
    try {
      await api(`/api/track/view-channels?kind=${kind}&viewId=${encodeURIComponent(id)}`, { method: 'DELETE' });
      pushNotice(messages.removed(name));
    } catch {
      put(id, prev);
      pushNotice(messages.error);
    }
  };

  return { connected, admin, channelOf: (id) => byView.get(id) ?? null, options, loadOptions, setChannel, removeChannel };
}
