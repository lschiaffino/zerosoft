'use client';

import { Fragment, useEffect, useId, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { TrackSavedView } from '@/lib/track-ux';
import { Link } from '@/i18n/navigation';
import TrackIcon from './TrackIcon';
import type { ViewChannels } from './useListViews';

/** Donde un admin conecta Slack al workspace. */
const CONNECT_SLACK_HREF = '/app/track/settings?tab=integrations';

interface SavedViewsMenuProps {
  views: TrackSavedView[];
  activeViewId?: string;
  /** Usuario actual: solo quien creó una vista la edita, comparte o borra. */
  userId: string;
  /** La vista activa difiere de lo guardado (filtros, agrupado, orden o vista). */
  dirty?: boolean;
  onSelect: (view: TrackSavedView) => void;
  onSetDefault: (id: string) => void;
  onRename: (id: string, name: string) => void;
  onDelete: (id: string) => void;
  onToggleShared: (id: string, shared: boolean) => void;
  onToggleFavorite: (id: string, favorite: boolean) => void;
  onUpdate: (id: string) => void;
  onCopyLink: (id: string) => void;
  /** Suscripción a la vista (aviso en el Inbox cuando un issue entra), como Linear. */
  isSubscribed?: (id: string) => boolean;
  onToggleSubscribed?: (view: TrackSavedView, subscribed: boolean) => void;
  /** El aviso de una vista suscripta también por DM de Slack (solo se ofrece con la vista suscripta). */
  isSlack?: (id: string) => boolean;
  onToggleSlack?: (view: TrackSavedView, slack: boolean) => void;
  /**
   * Canal de Slack de la vista (como Linear): publica ahí los issues nuevos de la vista. Lo elige su dueño o un
   * admin; sin Slack conectado, la opción va deshabilitada con un link a conectarlo.
   */
  channels?: ViewChannels;
  /** Exporta a CSV lo que se ve (Linear lo tiene en ⌘K y en el menú de la vista). Sin esto, no aparece. */
  onExport?: () => void;
  /** Abre el menú al montar (sidebar › team › Views). */
  defaultOpen?: boolean;
  /** Vistas de listas que no son de un team: sin favoritas ni por defecto; se comparten con el workspace. */
  personal?: boolean;
  /** Se pueden compartir (las de un team siempre; las demás según la lista: My issues no). */
  shareable?: boolean;
  labels: {
    title: string;
    empty: string;
    default: string;
    rename: string;
    delete: string;
  };
}

/**
 * Vistas guardadas del proyecto, como las de Linear: las mías y las del
 * equipo, con favoritas (aparecen en el sidebar), compartir con el equipo,
 * guardar los cambios actuales, copiar el link, renombrar y borrar.
 */
export default function SavedViewsMenu({
  views,
  activeViewId,
  userId,
  dirty = false,
  onSelect,
  onSetDefault,
  onRename,
  onDelete,
  onToggleShared,
  onToggleFavorite,
  onUpdate,
  onCopyLink,
  isSubscribed,
  onToggleSubscribed,
  isSlack,
  onToggleSlack,
  channels,
  onExport,
  defaultOpen = false,
  personal = false,
  shareable = !personal,
  labels,
}: SavedViewsMenuProps) {
  const t = useTranslations('track.ux.views');
  const [open, setOpen] = useState(defaultOpen);
  const [editing, setEditing] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  /** La vista con el panel del canal de Slack abierto. */
  const [channelFor, setChannelFor] = useState<string | null>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  const active = views.find((v) => v.id === activeViewId);
  const mine = views.filter((v) => v.user_id === userId);
  const team = views.filter((v) => v.user_id !== userId);
  // Las de un team se comparten con el team; las de otras listas, con todo el workspace.
  const k = personal ? 'workspace.' : '';

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrap.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  // Los canales se piden al abrir el panel (y si Slack aparece conectado después de abrirlo).
  const loadChannelOptions = channels?.loadOptions;
  const channelsConnected = Boolean(channels?.connected);
  useEffect(() => {
    if (channelFor && channelsConnected) loadChannelOptions?.();
  }, [channelFor, channelsConnected, loadChannelOptions]);

  const commit = (viewId: string) => {
    if (editName.trim()) onRename(viewId, editName.trim());
    setEditing(null);
  };

  const item = (view: TrackSavedView) => {
    const own = view.user_id === userId;
    const subscribed = Boolean(isSubscribed?.(view.id));
    const slack = subscribed && Boolean(isSlack?.(view.id));
    const channel = channels?.channelOf(view.id) ?? null;
    const canChannel = Boolean(channels) && (own || Boolean(channels?.admin));
    const channelOpen = canChannel && channelFor === view.id;
    const panelId = `${id}-channel-${view.id}`;
    return (
      <Fragment key={view.id}>
      <li className={`track-saved-view${activeViewId === view.id ? ' is-active' : ''}`} data-testid="track-saved-view">
        {editing === view.id ? (
          <input
            className="input"
            type="text"
            value={editName}
            aria-label={labels.rename}
            onChange={(e) => setEditName(e.target.value)}
            onBlur={() => commit(view.id)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit(view.id);
              if (e.key === 'Escape') {
                e.stopPropagation();
                setEditing(null);
              }
            }}
            autoFocus
          />
        ) : (
          <button
            type="button"
            className="track-saved-view-name"
            aria-current={activeViewId === view.id ? 'true' : undefined}
            onClick={() => {
              onSelect(view);
              setOpen(false);
            }}
          >
            <span>{view.name}</span>
            {view.is_default && <span className="track-saved-view-tag">{labels.default}</span>}
            {own && view.shared && <span className="track-saved-view-tag">{t(`${k}team`)}</span>}
            {!own && view.owner_name && <span className="track-saved-view-owner">{view.owner_name}</span>}
          </button>
        )}
        <span className="track-saved-view-actions">
          {!personal && (
          <button
            type="button"
            className={`btn btn-ghost btn-sm btn-icon track-fav${view.favorite ? ' is-on' : ''}`}
            onClick={() => onToggleFavorite(view.id, !view.favorite)}
            aria-pressed={view.favorite}
            aria-label={`${view.favorite ? t('unfavorite') : t('favorite')}: ${view.name}`}
            title={view.favorite ? t('unfavorite') : t('favorite')}
            data-testid="track-view-favorite"
          >
            <TrackIcon name="star" size={13} />
          </button>
          )}
          {onToggleSubscribed && (
            <button
              type="button"
              className={`btn btn-ghost btn-sm btn-icon${subscribed ? ' is-on' : ''}`}
              onClick={() => onToggleSubscribed(view, !subscribed)}
              aria-pressed={subscribed}
              aria-label={`${subscribed ? t('unsubscribe') : t('subscribe')}: ${view.name}`}
              title={subscribed ? t('unsubscribe') : t('subscribe')}
              data-testid="track-view-subscribe"
            >
              <TrackIcon name="bell" size={13} />
            </button>
          )}
          {onToggleSlack && subscribed && (
            <button
              type="button"
              className={`btn btn-ghost btn-sm btn-icon${slack ? ' is-on' : ''}`}
              onClick={() => onToggleSlack(view, !slack)}
              aria-pressed={slack}
              aria-label={`${slack ? t('slackOff') : t('slackOn')}: ${view.name}`}
              title={slack ? t('slackOff') : t('slackOn')}
              data-testid="track-view-subscribe-slack"
            >
              <TrackIcon name="slack" size={13} />
            </button>
          )}
          {canChannel && (
            <button
              type="button"
              className={`btn btn-ghost btn-sm btn-icon${channel ? ' is-on' : ''}`}
              onClick={() => {
                setChannelFor(channelOpen ? null : view.id);
              }}
              aria-expanded={channelOpen}
              aria-controls={channelOpen ? panelId : undefined}
              aria-label={`${channel ? t('channelOn', { channel: channel.channelName || channel.channelId }) : t('channel')}: ${view.name}`}
              title={channel ? t('channelOn', { channel: channel.channelName || channel.channelId }) : t('channel')}
              data-testid="track-view-channel"
              data-state={!channels?.connected ? 'disconnected' : channel ? 'on' : 'off'}
            >
              <TrackIcon name="channel" size={13} />
            </button>
          )}
          <button
            type="button"
            className="btn btn-ghost btn-sm btn-icon"
            onClick={() => onCopyLink(view.id)}
            aria-label={`${t('copyLink')}: ${view.name}`}
            title={t('copyLink')}
          >
            <TrackIcon name="link" size={13} />
          </button>
          {own && (
            <>
              {shareable && (
              <button
                type="button"
                className={`btn btn-ghost btn-sm btn-icon${view.shared ? ' is-on' : ''}`}
                onClick={() => onToggleShared(view.id, !view.shared)}
                aria-pressed={view.shared}
                aria-label={`${view.shared ? t('unshare') : t(`${k}share`)}: ${view.name}`}
                title={view.shared ? t('unshare') : t(`${k}share`)}
                data-testid="track-view-share"
              >
                <TrackIcon name="users" size={13} />
              </button>
              )}
              {!personal && !view.is_default && (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  onClick={() => onSetDefault(view.id)}
                  aria-label={`${labels.default}: ${view.name}`}
                  title={labels.default}
                >
                  <TrackIcon name="check" size={13} />
                </button>
              )}
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-icon"
                onClick={() => {
                  setEditing(view.id);
                  setEditName(view.name);
                }}
                aria-label={`${labels.rename}: ${view.name}`}
                title={labels.rename}
              >
                <TrackIcon name="pencil" size={13} />
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm btn-icon btn-danger"
                onClick={() => onDelete(view.id)}
                aria-label={`${labels.delete}: ${view.name}`}
                title={labels.delete}
              >
                <TrackIcon name="close" size={13} />
              </button>
            </>
          )}
        </span>
      </li>
      {channelOpen && channels && (
        <li className="track-view-channel" id={panelId} data-testid="track-view-channel-panel" data-state={channels.connected ? 'connected' : 'disconnected'}>
          <label className="track-view-channel-label" htmlFor={`${panelId}-select`}>
            {t('channelTitle')}
          </label>
          <select
            id={`${panelId}-select`}
            className="select"
            value={channel?.channelId ?? ''}
            disabled={!channels.connected || channels.options === null}
            aria-describedby={`${panelId}-help`}
            onChange={(e) => {
              const next = e.target.value;
              if (!next) void channels.removeChannel(view.id, view.name);
              else void channels.setChannel(view.id, next, view.name);
            }}
            data-testid="track-view-channel-select"
          >
            <option value="">{channels.connected && channels.options === null ? t('channelLoading') : t('channelNone')}</option>
            {channel && !channels.options?.some((o) => o.id === channel.channelId) && (
              <option value={channel.channelId}>#{channel.channelName || channel.channelId}</option>
            )}
            {(channels.options ?? []).map((o) => (
              <option key={o.id} value={o.id}>
                #{o.name}
              </option>
            ))}
          </select>
          {channels.connected ? (
            <p className="track-view-channel-help" id={`${panelId}-help`}>
              {channels.options && channels.options.length === 0 && !channel ? `${t('channelEmpty')} ` : ''}
              {t('channelHint')}
            </p>
          ) : (
            <p className="track-view-channel-help" id={`${panelId}-help`}>
              {t('channelDisconnected')}{' '}
              <Link href={CONNECT_SLACK_HREF} data-testid="track-view-channel-connect">
                {t('channelConnect')}
              </Link>
            </p>
          )}
        </li>
      )}
      </Fragment>
    );
  };

  return (
    <div
      className="track-saved-views"
      ref={wrap}
      data-tour="track-views"
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open && !editing) {
          e.preventDefault();
          e.stopPropagation();
          // Primero se cierra el panel del canal de Slack, y el foco vuelve a su botón.
          if (channelFor) {
            const viewId = channelFor;
            setChannelFor(null);
            wrap.current?.querySelector<HTMLElement>(`[aria-controls="${id}-channel-${viewId}"]`)?.focus();
            return;
          }
          setOpen(false);
          button.current?.focus();
        }
      }}
    >
      <button
        ref={button}
        type="button"
        className="btn btn-ghost btn-sm"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((v) => !v)}
        title={active?.name}
        data-testid="track-saved-views"
      >
        {/* Un nombre largo (hasta 100 caracteres) se corta con "…": antes empujaba la barra fuera de la pantalla. */}
        <span className="track-saved-views-label">{active ? active.name : labels.title}</span>
        {active && dirty && <span className="track-view-dirty" title={t('unsaved')} aria-label={t('unsaved')} />}
        <TrackIcon name="chevronDown" size={12} />
      </button>
      {open && (
        <div className="track-saved-views-menu" id={id} role="group" aria-label={labels.title}>
          {active && dirty && active.user_id === userId && (
            <button
              type="button"
              className="btn btn-sm track-saved-views-update"
              onClick={() => {
                onUpdate(active.id);
                setOpen(false);
              }}
              data-testid="track-view-update"
            >
              {t('update', { name: active.name })}
            </button>
          )}
          {views.length === 0 ? (
            <p className="track-saved-views-empty">{labels.empty}</p>
          ) : (
            <>
              {mine.length > 0 && (
                <>
                  <p className="track-saved-views-section">{t('mine')}</p>
                  <ul className="track-saved-view-list">{mine.map(item)}</ul>
                </>
              )}
              {team.length > 0 && (
                <>
                  <p className="track-saved-views-section">{t(`${k}teamViews`)}</p>
                  <ul className="track-saved-view-list">{team.map(item)}</ul>
                </>
              )}
            </>
          )}
          {onExport && (
            <div className="track-saved-views-foot">
              <button
                type="button"
                className="btn btn-ghost btn-sm track-saved-views-export"
                onClick={() => {
                  setOpen(false);
                  button.current?.focus();
                  onExport();
                }}
                data-testid="track-view-export"
              >
                {t('exportCsv')}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
