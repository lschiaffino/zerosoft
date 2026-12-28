'use client';

import { useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link } from '@/i18n/navigation';
import { KeyList, StatusLine, type LayoutCustomField, type Status } from './LayoutSettings';
import {
  ABOUT_PROPERTIES,
  cleanAppCardUrl,
  customTabCards,
  defaultRecordLayout,
  homeColumn,
  isCustomCardId,
  isCustomTabId,
  MAX_ABOUT_PROPERTIES,
  MAX_CARD_NAME,
  MAX_CARD_PROPERTIES,
  MAX_CARD_URL,
  MAX_CUSTOM_CARDS,
  newCustomCardId,
  reportCardsAllowed,
  type CustomCardType,
  type RecordCustomCard,
  MAX_CUSTOM_TABS,
  MAX_TAB_CARDS,
  MAX_TAB_NAME,
  MAX_TEAM_VIEWS,
  MAX_VIEW_NAME,
  newCustomTabId,
  RECORD_LAYOUT_ENTITIES,
  recordLayoutKind,
  recordCardLabelKey,
  recordPropertyLabelKey,
  REQUIRED_CARDS,
  type MiddleTab,
  type RecordColumn,
  type RecordLayout,
  type RecordLayoutConfig,
  type RecordLayoutEntity,
} from '@/lib/crm-record-layout-shared';

const DEFAULT_VIEW = 'default';

/** Lista de tarjetas que se ordena en Ajustes: las dos columnas de los costados y el Resumen del medio. */
type CardList = RecordColumn | 'overview';

function newViewId(): string {
  return `v_${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36).slice(-4)}`;
}

/**
 * Ajustes › Datos › Ficha de registro, como "Record customization" de
 * HubSpot: por objeto, una vista por defecto y vistas para equipos de ventas.
 * En cada vista, qué tarjetas van en la columna izquierda y en la derecha, en
 * qué orden, cuáles se ocultan y qué propiedades muestra "Acerca de". Se
 * guarda con cada cambio. Solo owner y admins lo cambian; a los demás se les
 * muestra tal cual.
 */
export default function RecordLayoutPanel({
  initial,
  teams,
  customFields,
  canEdit,
  objects = [],
  reports = [],
}: {
  initial: Partial<Record<RecordLayoutEntity, RecordLayoutConfig>>;
  teams: Array<{ id: string; name: string }>;
  customFields: LayoutCustomField[];
  canEdit: boolean;
  /** Objetos propios del workspace: cada uno tiene su ficha (`obj:<id>`). */
  objects?: Array<{ entity: string; name: string; primaryLabel: string }>;
  /** Reportes propios del workspace, para las tarjetas de reporte. */
  reports?: Array<{ id: string; name: string }>;
}) {
  const t = useTranslations('crm');
  const [entity, setEntity] = useState<RecordLayoutEntity>('contacts');
  const [busy, setBusy] = useState(false);
  // Estado propio, sin tomar lo que traen los refrescos de Ajustes: cada guardado manda la configuración
  // entera del objeto, y un refresco armado antes del último guardado la pisaría con una vieja.
  const [configs, setConfigs] = useState(initial);
  const [viewId, setViewId] = useState(DEFAULT_VIEW);
  const [status, setStatus] = useState<Status>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState('');
  const [nameError, setNameError] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  // Pestaña propia nueva: su nombre, y cuál se está por borrar (pide confirmación).
  const [tabName, setTabName] = useState('');
  const [tabNameError, setTabNameError] = useState(false);
  const [confirmTab, setConfirmTab] = useState<string | null>(null);
  // Tarjeta armada nueva: nombre, tipo y reporte; y cuál se está por borrar (pide confirmación).
  const [cardName, setCardName] = useState('');
  const [cardType, setCardType] = useState<CustomCardType>('properties');
  const [cardReport, setCardReport] = useState('');
  const [cardUrl, setCardUrl] = useState('');
  const [cardError, setCardError] = useState<'name' | 'report' | 'url' | null>(null);
  const [confirmCard, setConfirmCard] = useState<string | null>(null);

  const config = configs[entity] ?? { default: defaultRecordLayout(entity), views: [] };
  const object = objects.find((o) => o.entity === entity);
  const view = viewId === DEFAULT_VIEW ? null : (config.views.find((v) => v.id === viewId) ?? null);
  const layout = view ? view.layout : config.default;
  const viewIndex = view ? config.views.indexOf(view) : -1;

  const customs = customFields.filter((f) => f.entity === entity);
  const customLabel = new Map(customs.map((f) => [`custom.${f.name}`, f.label]));
  const propLabel = (k: string) =>
    customLabel.get(k) ??
    (object && k === 'name' ? object.primaryLabel || t('objects.defaultPrimary') : null) ??
    (t.has(recordPropertyLabelKey(entity, k)) ? t(recordPropertyLabelKey(entity, k)) : k);
  const cardLabel = (c: string) =>
    isCustomCardId(c) ? (layout.customCards.find((x) => x.id === c)?.name ?? '') : t(recordCardLabelKey(entity, c));
  const allProps = [...ABOUT_PROPERTIES[recordLayoutKind(entity)], ...customs.map((f) => `custom.${f.name}`)];
  const availableProps = allProps.filter((k) => !layout.about.includes(k));
  const reportsAllowed = reportCardsAllowed(entity);
  const reportName = new Map(reports.map((r) => [r.id, r.name]));
  const teamName = new Map(teams.map((x) => [x.id, x.name]));
  const viewLabel = (v: { name: string }) => v.name || t('recordLayout.untitled');

  async function save(next: RecordLayoutConfig) {
    const prev = configs[entity];
    setConfigs((c) => ({ ...c, [entity]: next }));
    setBusy(true);
    setStatus(null);
    const res = await fetch('/api/crm/record-layouts', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ entity, ...next }),
    }).catch(() => null);
    const saved = res?.ok ? ((await res.json().catch(() => null)) as { config?: RecordLayoutConfig } | null) : null;
    setBusy(false);
    if (!res?.ok) {
      setConfigs((c) => ({ ...c, [entity]: prev }));
      setStatus({ kind: 'error', text: t('errors.generic') });
      return false;
    }
    if (saved?.config) setConfigs((c) => ({ ...c, [entity]: saved.config! }));
    setStatus({ kind: 'saved', text: t('createForm.saved') });
    return true;
  }

  const setLayout = (next: RecordLayout) =>
    void save(view ? { ...config, views: config.views.map((v) => (v.id === view.id ? { ...v, layout: next } : v)) } : { ...config, default: next });

  const patchView = (patch: Partial<{ name: string; teamIds: string[] }>) => {
    if (!view) return;
    void save({ ...config, views: config.views.map((v) => (v.id === view.id ? { ...v, ...patch } : v)) });
  };

  async function createView() {
    const name = newName.trim();
    if (!name) {
      setNameError(true);
      return;
    }
    const id = newViewId();
    // Arranca como copia de la vista por defecto: el admin cambia solo lo que el equipo necesita distinto.
    const ok = await save({ ...config, views: [...config.views, { id, name, teamIds: [], layout: structuredClone(config.default) }] });
    if (!ok) return;
    setViewId(id);
    setCreating(false);
    setNewName('');
  }

  function moveView(delta: number) {
    if (!view) return;
    const next = [...config.views];
    const j = viewIndex + delta;
    if (j < 0 || j >= next.length) return;
    [next[viewIndex], next[j]] = [next[j], next[viewIndex]];
    void save({ ...config, views: next });
  }

  async function deleteView() {
    if (!view) return;
    const ok = await save({ ...config, views: config.views.filter((v) => v.id !== view.id) });
    if (!ok) return;
    setConfirmDelete(false);
    setViewId(DEFAULT_VIEW);
  }

  function moveCard(column: CardList, i: number, delta: number) {
    const list = [...layout[column]];
    const j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setLayout({ ...layout, [column]: list });
  }

  function switchColumn(column: RecordColumn, card: string) {
    const other: RecordColumn = column === 'left' ? 'right' : 'left';
    setLayout({ ...layout, [column]: layout[column].filter((c) => c !== card), [other]: [...layout[other], card] });
  }

  function moveTab(i: number, delta: number) {
    const list = [...layout.tabs];
    const j = i + delta;
    if (j < 0 || j >= list.length) return;
    [list[i], list[j]] = [list[j], list[i]];
    setLayout({ ...layout, tabs: list });
  }

  const tabLabel = (tab: MiddleTab) =>
    isCustomTabId(tab) ? (layout.customTabs.find((x) => x.id === tab)?.name ?? '') : t(`record.layoutTabs.${tab}`);

  function addTab(e: FormEvent) {
    e.preventDefault();
    const name = tabName.trim();
    if (!name) {
      setTabNameError(true);
      return;
    }
    const id = newCustomTabId();
    setLayout({ ...layout, customTabs: [...layout.customTabs, { id, name, cards: [] }], tabs: [...layout.tabs, id] });
    setTabName('');
  }

  function patchTab(id: string, patch: Partial<{ name: string; cards: string[] }>) {
    setLayout({ ...layout, customTabs: layout.customTabs.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  }

  function removeTab(id: string) {
    setLayout({ ...layout, customTabs: layout.customTabs.filter((x) => x.id !== id), tabs: layout.tabs.filter((x) => x !== id) });
    setConfirmTab(null);
  }

  function addCard(e: FormEvent) {
    e.preventDefault();
    const name = cardName.trim();
    const type: CustomCardType = cardType === 'report' && !reportsAllowed ? 'properties' : cardType;
    if (!name) {
      setCardError('name');
      return;
    }
    if (type === 'report' && !cardReport) {
      setCardError('report');
      return;
    }
    const url = type === 'app' ? cleanAppCardUrl(cardUrl) : null;
    if (type === 'app' && !url) {
      setCardError('url');
      return;
    }
    const card: RecordCustomCard = {
      id: newCustomCardId(),
      name,
      type,
      properties: [],
      reportId: type === 'report' ? cardReport : null,
      ...(type === 'app' ? { url } : {}),
    };
    // Las de propiedades arrancan a la izquierda, con las otras propiedades; las de reporte, a la derecha.
    const column: RecordColumn = type === 'properties' ? 'left' : 'right';
    setLayout({ ...layout, customCards: [...layout.customCards, card], [column]: [...layout[column], card.id] });
    setCardName('');
    setCardReport('');
    setCardUrl('');
    setCardError(null);
  }

  function patchCard(id: string, patch: Partial<Pick<RecordCustomCard, 'name' | 'properties' | 'reportId' | 'url'>>) {
    setLayout({ ...layout, customCards: layout.customCards.map((x) => (x.id === id ? { ...x, ...patch } : x)) });
  }

  function removeCard(id: string) {
    setLayout({
      ...layout,
      customCards: layout.customCards.filter((x) => x.id !== id),
      left: layout.left.filter((x) => x !== id),
      right: layout.right.filter((x) => x !== id),
      hidden: layout.hidden.filter((x) => x !== id),
      customTabs: layout.customTabs.map((x) => ({ ...x, cards: x.cards.filter((c) => c !== id) })),
    });
    setConfirmCard(null);
  }

  function hideCard(column: CardList, card: string) {
    setLayout({ ...layout, [column]: layout[column].filter((c) => c !== card), hidden: [...layout.hidden, card] });
  }

  function showCard(card: string) {
    // Vuelve a su columna de siempre, al final.
    const column = homeColumn(entity, card, layout.customCards);
    setLayout({ ...layout, hidden: layout.hidden.filter((c) => c !== card), [column]: [...layout[column], card] });
  }

  const column = (col: CardList) => (
    <section className="rl-column" aria-labelledby={`rl-col-${col}`} data-testid={`record-layout-${col}`}>
      <h3 className="layout-sub" id={`rl-col-${col}`}>
        {t(col === 'overview' ? 'recordLayout.overviewCards' : `recordLayout.${col}`)}
      </h3>
      {layout[col].length === 0 ? (
        <p className="muted layout-empty">{t('recordLayout.empty')}</p>
      ) : (
        <ol className="create-form-list">
          {layout[col].map((card, i) => {
            const label = cardLabel(card);
            const required = REQUIRED_CARDS.includes(card);
            return (
              <li key={card} className="create-form-row layout-row" data-testid={`record-layout-card-${card}`}>
                <span className="create-form-name">
                  {label}
                  {isCustomCardId(card) && <span className="muted create-form-note">{t('recordLayout.customCardNote')}</span>}
                  {required && <span className="muted create-form-note">{t('recordLayout.required')}</span>}
                </span>
                {canEdit && (
                  <span className="create-form-tools">
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-icon"
                      onClick={() => moveCard(col, i, -1)}
                      disabled={busy || i === 0}
                      aria-label={`${t('settings.moveUp')}: ${label}`}
                      title={t('settings.moveUp')}
                      data-testid={`record-layout-up-${card}`}
                    >
                      <span aria-hidden="true">↑</span>
                    </button>
                    <button
                      type="button"
                      className="btn btn-ghost btn-sm btn-icon"
                      onClick={() => moveCard(col, i, 1)}
                      disabled={busy || i === layout[col].length - 1}
                      aria-label={`${t('settings.moveDown')}: ${label}`}
                      title={t('settings.moveDown')}
                      data-testid={`record-layout-down-${card}`}
                    >
                      <span aria-hidden="true">↓</span>
                    </button>
                    {col !== 'overview' && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm btn-icon"
                        onClick={() => switchColumn(col, card)}
                        disabled={busy}
                        aria-label={`${t(col === 'left' ? 'recordLayout.toRight' : 'recordLayout.toLeft')}: ${label}`}
                        title={t(col === 'left' ? 'recordLayout.toRight' : 'recordLayout.toLeft')}
                        data-testid={`record-layout-switch-${card}`}
                      >
                        <span aria-hidden="true">{col === 'left' ? '→' : '←'}</span>
                      </button>
                    )}
                    {!required && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm layout-hide"
                        onClick={() => hideCard(col, card)}
                        disabled={busy}
                        aria-label={`${t('layouts.hide')}: ${label}`}
                        data-testid={`record-layout-hide-${card}`}
                      >
                        {t('layouts.hide')}
                      </button>
                    )}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );

  return (
    <div className="create-form layout-panel rl-panel" data-testid="record-layout-panel">
      <div className="rl-pickers">
        <div className="ui-field">
          <label className="label" htmlFor="record-layout-entity">
            {t('recordLayout.object')}
          </label>
          <select
            id="record-layout-entity"
            className="select"
            value={entity}
            onChange={(e) => {
              setEntity(e.target.value as RecordLayoutEntity);
              setViewId(DEFAULT_VIEW);
              setConfirmDelete(false);
              setStatus(null);
            }}
          >
            {RECORD_LAYOUT_ENTITIES.map((en) => (
              <option key={en} value={en}>
                {t(`settings.entities.${en}`)}
              </option>
            ))}
            {objects.map((o) => (
              <option key={o.entity} value={o.entity}>
                {o.name}
              </option>
            ))}
          </select>
        </div>
        <div className="ui-field">
          <label className="label" htmlFor="record-layout-view">
            {t('recordLayout.view')}
          </label>
          <select
            id="record-layout-view"
            className="select"
            value={view ? view.id : DEFAULT_VIEW}
            onChange={(e) => {
              setViewId(e.target.value);
              setConfirmDelete(false);
              setStatus(null);
            }}
          >
            <option value={DEFAULT_VIEW}>{t('recordLayout.defaultView')}</option>
            {config.views.map((v) => (
              <option key={v.id} value={v.id}>
                {viewLabel(v)}
              </option>
            ))}
          </select>
        </div>
        {canEdit && !creating && config.views.length < MAX_TEAM_VIEWS && (
          <button
            type="button"
            className="btn btn-secondary btn-sm rl-new"
            onClick={() => {
              setCreating(true);
              setNameError(false);
            }}
            disabled={busy}
            data-testid="record-layout-new-view"
          >
            {t('recordLayout.newView')}
          </button>
        )}
      </div>

      {creating && (
        <form
          className="rl-create"
          onSubmit={(e) => {
            e.preventDefault();
            void createView();
          }}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              setCreating(false);
              setNewName('');
            }
          }}
        >
          <label className="label" htmlFor="record-layout-new-name">
            {t('recordLayout.viewName')}
          </label>
          <div className="rl-create-row">
            <input
              id="record-layout-new-name"
              className="input"
              value={newName}
              maxLength={MAX_VIEW_NAME}
              autoFocus
              onChange={(e) => {
                setNewName(e.target.value);
                setNameError(false);
              }}
              aria-invalid={nameError || undefined}
              aria-describedby={nameError ? 'record-layout-new-name-error' : undefined}
              data-testid="record-layout-new-name"
            />
            <button type="submit" className="btn btn-primary btn-sm" disabled={busy} data-testid="record-layout-create">
              {t('recordLayout.create')}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => {
                setCreating(false);
                setNewName('');
              }}
            >
              {t('recordLayout.cancel')}
            </button>
          </div>
          {nameError && (
            <p className="ui-error" id="record-layout-new-name-error" role="alert">
              {t('recordLayout.nameRequired')}
            </p>
          )}
        </form>
      )}

      {view ? (
        <div className="rl-view" data-testid="record-layout-view-meta">
          <div className="ui-field rl-view-name">
            <label className="label" htmlFor={`record-layout-name-${view.id}`}>
              {t('recordLayout.viewName')}
            </label>
            <input
              key={view.id}
              id={`record-layout-name-${view.id}`}
              className="input"
              defaultValue={view.name}
              maxLength={MAX_VIEW_NAME}
              disabled={!canEdit || busy}
              onBlur={(e) => {
                const name = e.target.value.trim();
                if (name && name !== view.name) patchView({ name });
                else e.target.value = view.name;
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') e.currentTarget.blur();
                if (e.key === 'Escape') {
                  e.currentTarget.value = view.name;
                  e.currentTarget.blur();
                }
              }}
            />
          </div>
          <fieldset className="rl-teams" data-testid="record-layout-teams">
            <legend className="label">{t('recordLayout.teams')}</legend>
            {teams.length === 0 ? (
              <p className="ui-help">
                {t.rich('recordLayout.noSalesTeams', {
                  link: (chunks) => <Link href="/app/crm/settings?tab=access">{chunks}</Link>,
                })}
              </p>
            ) : (
              <div className="rl-team-list">
                {teams.map((team) => (
                  <label key={team.id} className="fb-check">
                    <input
                      type="checkbox"
                      checked={view.teamIds.includes(team.id)}
                      disabled={!canEdit || busy}
                      onChange={(e) =>
                        patchView({ teamIds: e.target.checked ? [...view.teamIds, team.id] : view.teamIds.filter((x) => x !== team.id) })
                      }
                      data-testid={`record-layout-team-${team.id}`}
                    />
                    {team.name}
                  </label>
                ))}
              </div>
            )}
            <p className="ui-help">
              {view.teamIds.length === 0 && teams.length > 0 ? t('recordLayout.noTeamsPicked') : t('recordLayout.teamsHelp')}
            </p>
          </fieldset>
          <div className="rl-view-tools">
            <span className="muted rl-priority">{t('recordLayout.priority', { n: viewIndex + 1, total: config.views.length })}</span>
            {canEdit && (
              <>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  onClick={() => moveView(-1)}
                  disabled={busy || viewIndex === 0}
                  aria-label={t('recordLayout.moveUp')}
                  title={t('recordLayout.moveUp')}
                  data-testid="record-layout-view-up"
                >
                  <span aria-hidden="true">↑</span>
                </button>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm btn-icon"
                  onClick={() => moveView(1)}
                  disabled={busy || viewIndex === config.views.length - 1}
                  aria-label={t('recordLayout.moveDown')}
                  title={t('recordLayout.moveDown')}
                  data-testid="record-layout-view-down"
                >
                  <span aria-hidden="true">↓</span>
                </button>
                {confirmDelete ? (
                  <span
                    className="rl-confirm"
                    role="group"
                    aria-label={t('recordLayout.deleteView')}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.stopPropagation();
                        setConfirmDelete(false);
                      }
                    }}
                  >
                    <span className="ui-help">{t('recordLayout.deleteConfirm', { name: viewLabel(view) })}</span>
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={() => void deleteView()}
                      disabled={busy}
                      autoFocus
                      data-testid="record-layout-delete-confirm"
                    >
                      {t('recordLayout.deleteView')}
                    </button>
                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmDelete(false)}>
                      {t('recordLayout.cancel')}
                    </button>
                  </span>
                ) : (
                  <button
                    type="button"
                    className="btn btn-ghost btn-danger btn-sm rl-delete"
                    onClick={() => setConfirmDelete(true)}
                    disabled={busy}
                    data-testid="record-layout-delete-view"
                  >
                    {t('recordLayout.deleteView')}
                  </button>
                )}
              </>
            )}
          </div>
        </div>
      ) : (
        <p className="ui-help rl-default-help">
          {t('recordLayout.defaultHelp')}
          {config.views.length > 0 && (
            <>
              {' '}
              {config.views
                .map((v) => `${viewLabel(v)}${v.teamIds.length ? ` (${v.teamIds.map((x) => teamName.get(x) ?? '').filter(Boolean).join(', ')})` : ''}`)
                .join(' · ')}
            </>
          )}
        </p>
      )}

      <div className="rl-columns">
        {column('left')}
        {column('right')}
      </div>

      <section className="rl-ctabs rl-ccards" aria-labelledby="rl-ccards-title" data-testid="record-layout-custom-cards">
        <h3 className="layout-sub" id="rl-ccards-title">
          {t('recordLayout.customCardsTitle')}
        </h3>
        <p className="ui-help layout-sub-help">{t(reportsAllowed ? 'recordLayout.customCardsHelp' : 'recordLayout.customCardsHelpNoReports')}</p>
        <p className="ui-help layout-sub-help">{t('recordLayout.appCardsHelp')}</p>
        {layout.customCards.length === 0 && <p className="muted layout-empty">{t('recordLayout.noCustomCards')}</p>}
        {layout.customCards.map((card) => (
          <div key={card.id} className="rl-ctab" data-testid={`record-layout-ccard-${card.id}`}>
            <div className="rl-ctab-head">
              <label className="label rl-ccard-label" htmlFor={`rl-ccard-name-${card.id}`}>
                {t('recordLayout.cardName')}
                <span className="muted create-form-note">{t(`recordLayout.cardTypes.${card.type}`)}</span>
              </label>
              <div className="rl-create-row">
                <input
                  key={`${view?.id ?? DEFAULT_VIEW}-${card.id}-${card.name}`}
                  id={`rl-ccard-name-${card.id}`}
                  className="input"
                  defaultValue={card.name}
                  maxLength={MAX_CARD_NAME}
                  disabled={!canEdit || busy}
                  data-testid={`record-layout-ccard-name-${card.id}`}
                  onBlur={(e) => {
                    const name = e.target.value.trim();
                    if (name && name !== card.name) patchCard(card.id, { name });
                    else e.target.value = card.name;
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') e.currentTarget.blur();
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      e.currentTarget.value = card.name;
                      e.currentTarget.blur();
                    }
                  }}
                />
                {canEdit &&
                  (confirmCard === card.id ? (
                    <span
                      className="rl-confirm"
                      role="group"
                      aria-label={t('recordLayout.deleteCard')}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setConfirmCard(null);
                        }
                      }}
                    >
                      <span className="ui-help">{t('recordLayout.deleteCardConfirm', { name: card.name })}</span>
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => removeCard(card.id)}
                        disabled={busy}
                        autoFocus
                        data-testid={`record-layout-ccard-delete-confirm-${card.id}`}
                      >
                        {t('recordLayout.deleteCard')}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmCard(null)}>
                        {t('recordLayout.cancel')}
                      </button>
                    </span>
                  ) : (
                    <button
                      type="button"
                      className="btn btn-ghost btn-danger btn-sm"
                      onClick={() => setConfirmCard(card.id)}
                      disabled={busy}
                      data-testid={`record-layout-ccard-delete-${card.id}`}
                    >
                      {t('recordLayout.deleteCard')}
                    </button>
                  ))}
              </div>
            </div>
            {card.type === 'app' ? (
              <AppCardSettings
                key={`app-${entity}-${view?.id ?? DEFAULT_VIEW}-${card.id}-${card.url ?? ''}`}
                card={card}
                canEdit={canEdit}
                busy={busy}
                onUrl={(url) => patchCard(card.id, { url })}
              />
            ) : card.type === 'properties' ? (
              <KeyList
                key={`ccard-${entity}-${view?.id ?? DEFAULT_VIEW}-${card.id}`}
                id={`record-layout-ccard-${card.id}-props`}
                keys={card.properties}
                available={allProps.filter((k) => !card.properties.includes(k))}
                labelOf={propLabel}
                max={MAX_CARD_PROPERTIES}
                canEdit={canEdit}
                busy={busy}
                onChange={(properties) => patchCard(card.id, { properties })}
              />
            ) : (
              <div className="ui-field rl-ccard-report">
                <label className="label" htmlFor={`rl-ccard-report-${card.id}`}>
                  {t('recordLayout.cardReport')}
                </label>
                <select
                  id={`rl-ccard-report-${card.id}`}
                  className="select"
                  value={card.reportId ?? ''}
                  disabled={!canEdit || busy}
                  onChange={(e) => e.target.value && patchCard(card.id, { reportId: e.target.value })}
                  aria-invalid={!card.reportId || undefined}
                  data-testid={`record-layout-ccard-report-${card.id}`}
                >
                  {!card.reportId && <option value="">{t('recordLayout.pickReport')}</option>}
                  {reports.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <p className="ui-help">
                  {card.reportId && reportName.has(card.reportId) ? t('recordLayout.reportCardHelp') : t('recordLayout.reportMissing')}
                </p>
              </div>
            )}
          </div>
        ))}
        {canEdit && layout.customCards.length < MAX_CUSTOM_CARDS && (
          <form className="rl-create rl-ctab-new" onSubmit={addCard} data-testid="record-layout-ccard-new">
            <span className="label">{t('recordLayout.newCard')}</span>
            <div className="rl-create-row">
              <input
                className="input"
                value={cardName}
                maxLength={MAX_CARD_NAME}
                placeholder={t('recordLayout.cardNamePlaceholder')}
                aria-label={t('recordLayout.cardName')}
                onChange={(e) => {
                  setCardName(e.target.value);
                  setCardError(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setCardName('');
                    setCardError(null);
                  }
                }}
                aria-invalid={cardError === 'name' || undefined}
                aria-describedby={cardError ? 'rl-ccard-new-error' : undefined}
                disabled={busy}
                data-testid="record-layout-ccard-new-name"
              />
              <select
                className="select rl-ccard-type"
                value={cardType}
                aria-label={t('recordLayout.cardType')}
                onChange={(e) => {
                  setCardType(e.target.value as CustomCardType);
                  setCardError(null);
                }}
                disabled={busy}
                data-testid="record-layout-ccard-new-type"
              >
                <option value="properties">{t('recordLayout.cardTypes.properties')}</option>
                {reportsAllowed && <option value="report">{t('recordLayout.cardTypes.report')}</option>}
                <option value="app">{t('recordLayout.cardTypes.app')}</option>
              </select>
            </div>
            {cardType === 'app' && (
              <div className="rl-create-row">
                <input
                  className="input rl-ccard-url"
                  type="url"
                  inputMode="url"
                  value={cardUrl}
                  maxLength={MAX_CARD_URL}
                  placeholder="https://"
                  aria-label={t('recordLayout.cardUrl')}
                  aria-invalid={cardError === 'url' || undefined}
                  onChange={(e) => {
                    setCardUrl(e.target.value);
                    setCardError(null);
                  }}
                  disabled={busy}
                  data-testid="record-layout-ccard-new-url"
                />
              </div>
            )}
            {reportsAllowed && cardType === 'report' && (
              <div className="rl-create-row">
                {reports.length ? (
                  <select
                    className="select rl-ccard-report-pick"
                    value={cardReport}
                    aria-label={t('recordLayout.cardReport')}
                    aria-invalid={cardError === 'report' || undefined}
                    onChange={(e) => {
                      setCardReport(e.target.value);
                      setCardError(null);
                    }}
                    disabled={busy}
                    data-testid="record-layout-ccard-new-report"
                  >
                    <option value="">{t('recordLayout.pickReport')}</option>
                    {reports.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                ) : (
                  <p className="ui-help">
                    {t.rich('recordLayout.noReports', {
                      link: (chunks) => <Link href="/app/crm/reports/custom/new">{chunks}</Link>,
                    })}
                  </p>
                )}
              </div>
            )}
            <div className="rl-create-row">
              <button
                type="submit"
                className="btn btn-secondary btn-sm"
                disabled={busy || (reportsAllowed && cardType === 'report' && !reports.length)}
                data-testid="record-layout-ccard-add"
              >
                {t('recordLayout.createCard')}
              </button>
            </div>
            {cardError && (
              <p className="ui-error" id="rl-ccard-new-error" role="alert">
                {t(
                  cardError === 'name'
                    ? 'recordLayout.cardNameRequired'
                    : cardError === 'url'
                      ? 'recordLayout.cardUrlInvalid'
                      : 'recordLayout.cardReportRequired',
                )}
              </p>
            )}
          </form>
        )}
      </section>

      <div className="rl-middle" data-testid="record-layout-middle">
        <h3 className="layout-sub">{t('recordLayout.middleTitle')}</h3>
        <p className="ui-help layout-sub-help">{t('recordLayout.middleHelp')}</p>
        <div className="rl-columns">
          <section className="rl-column" aria-labelledby="rl-col-tabs" data-testid="record-layout-tabs">
            <h3 className="layout-sub" id="rl-col-tabs">
              {t('recordLayout.tabsTitle')}
            </h3>
            <ol className="create-form-list">
              {layout.tabs.map((tab: MiddleTab, i) => {
                const label = tabLabel(tab);
                return (
                  <li key={tab} className="create-form-row layout-row" data-testid={`record-layout-tab-${tab}`}>
                    <span className="create-form-name">
                      {label}
                      {isCustomTabId(tab) && <span className="muted create-form-note">{t('recordLayout.customTabNote')}</span>}
                      {i === 0 && <span className="muted create-form-note">{t('recordLayout.opensFirst')}</span>}
                    </span>
                    {canEdit && (
                      <span className="create-form-tools">
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-icon"
                          onClick={() => moveTab(i, -1)}
                          disabled={busy || i === 0}
                          aria-label={`${t('settings.moveUp')}: ${label}`}
                          title={t('settings.moveUp')}
                          data-testid={`record-layout-tab-up-${tab}`}
                        >
                          <span aria-hidden="true">↑</span>
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm btn-icon"
                          onClick={() => moveTab(i, 1)}
                          disabled={busy || i === layout.tabs.length - 1}
                          aria-label={`${t('settings.moveDown')}: ${label}`}
                          title={t('settings.moveDown')}
                          data-testid={`record-layout-tab-down-${tab}`}
                        >
                          <span aria-hidden="true">↓</span>
                        </button>
                      </span>
                    )}
                  </li>
                );
              })}
            </ol>
          </section>
          {column('overview')}
        </div>

        <section className="rl-ctabs" aria-labelledby="rl-ctabs-title" data-testid="record-layout-custom-tabs">
          <h3 className="layout-sub" id="rl-ctabs-title">
            {t('recordLayout.customTabsTitle')}
          </h3>
          <p className="ui-help layout-sub-help">{t('recordLayout.customTabsHelp')}</p>
          {layout.customTabs.length === 0 && <p className="muted layout-empty">{t('recordLayout.noCustomTabs')}</p>}
          {layout.customTabs.map((tab) => {
            const available = customTabCards(entity, layout.customCards).filter((c) => !tab.cards.includes(c));
            return (
              <div key={tab.id} className="rl-ctab" data-testid={`record-layout-ctab-${tab.id}`}>
                <div className="rl-ctab-head">
                  <label className="label" htmlFor={`rl-ctab-name-${tab.id}`}>
                    {t('recordLayout.tabName')}
                  </label>
                  <div className="rl-create-row">
                    <input
                      key={`${view?.id ?? DEFAULT_VIEW}-${tab.id}-${tab.name}`}
                      id={`rl-ctab-name-${tab.id}`}
                      className="input"
                      defaultValue={tab.name}
                      maxLength={MAX_TAB_NAME}
                      disabled={!canEdit || busy}
                      data-testid={`record-layout-ctab-name-${tab.id}`}
                      onBlur={(e) => {
                        const name = e.target.value.trim();
                        if (name && name !== tab.name) patchTab(tab.id, { name });
                        else e.target.value = tab.name;
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur();
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          e.currentTarget.value = tab.name;
                          e.currentTarget.blur();
                        }
                      }}
                    />
                    {canEdit &&
                      (confirmTab === tab.id ? (
                        <span
                          className="rl-confirm"
                          role="group"
                          aria-label={t('recordLayout.deleteTab')}
                          onKeyDown={(e) => {
                            if (e.key === 'Escape') {
                              e.stopPropagation();
                              setConfirmTab(null);
                            }
                          }}
                        >
                          <span className="ui-help">{t('recordLayout.deleteTabConfirm', { name: tab.name })}</span>
                          <button
                            type="button"
                            className="btn btn-danger btn-sm"
                            onClick={() => removeTab(tab.id)}
                            disabled={busy}
                            autoFocus
                            data-testid={`record-layout-ctab-delete-confirm-${tab.id}`}
                          >
                            {t('recordLayout.deleteTab')}
                          </button>
                          <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmTab(null)}>
                            {t('recordLayout.cancel')}
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-ghost btn-danger btn-sm"
                          onClick={() => setConfirmTab(tab.id)}
                          disabled={busy}
                          data-testid={`record-layout-ctab-delete-${tab.id}`}
                        >
                          {t('recordLayout.deleteTab')}
                        </button>
                      ))}
                  </div>
                </div>
                <KeyList
                  key={`ctab-${entity}-${view?.id ?? DEFAULT_VIEW}-${tab.id}`}
                  id={`record-layout-ctab-${tab.id}-cards`}
                  keys={tab.cards}
                  available={available}
                  labelOf={cardLabel}
                  max={MAX_TAB_CARDS}
                  canEdit={canEdit}
                  busy={busy}
                  onChange={(cards) => patchTab(tab.id, { cards })}
                  labels={{
                    empty: t('recordLayout.customTabEmpty'),
                    pick: t('recordLayout.pickCard'),
                    add: t('recordLayout.addCard'),
                    allAdded: t('recordLayout.allCardsAdded'),
                    full: t('recordLayout.tabFull', { max: MAX_TAB_CARDS }),
                  }}
                />
              </div>
            );
          })}
          {canEdit && layout.customTabs.length < MAX_CUSTOM_TABS && (
            <form className="rl-create rl-ctab-new" onSubmit={addTab}>
              <label className="label" htmlFor="rl-ctab-new-name">
                {t('recordLayout.newTab')}
              </label>
              <div className="rl-create-row">
                <input
                  id="rl-ctab-new-name"
                  className="input"
                  value={tabName}
                  maxLength={MAX_TAB_NAME}
                  placeholder={t('recordLayout.tabNamePlaceholder')}
                  onChange={(e) => {
                    setTabName(e.target.value);
                    setTabNameError(false);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      e.stopPropagation();
                      setTabName('');
                      setTabNameError(false);
                    }
                  }}
                  aria-invalid={tabNameError || undefined}
                  aria-describedby={tabNameError ? 'rl-ctab-new-name-error' : undefined}
                  disabled={busy}
                  data-testid="record-layout-ctab-new-name"
                />
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy} data-testid="record-layout-ctab-add">
                  {t('recordLayout.addTab')}
                </button>
              </div>
              {tabNameError && (
                <p className="ui-error" id="rl-ctab-new-name-error" role="alert">
                  {t('recordLayout.tabNameRequired')}
                </p>
              )}
            </form>
          )}
        </section>
      </div>

      {layout.hidden.length > 0 && (
        <div className="layout-hidden" data-testid="record-layout-hidden">
          <span className="ui-help">{t('recordLayout.hiddenCards')}</span>
          <ul className="layout-hidden-list">
            {layout.hidden.map((card) => (
              <li key={card}>
                <span>{cardLabel(card)}</span>
                {canEdit && (
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => showCard(card)}
                    disabled={busy}
                    aria-label={`${t('layouts.show')}: ${cardLabel(card)}`}
                    data-testid={`record-layout-show-${card}`}
                  >
                    {t('layouts.show')}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      <h3 className="layout-sub">{t('recordLayout.aboutTitle')}</h3>
      <p className="ui-help layout-sub-help">{t('recordLayout.aboutHelp')}</p>
      <KeyList
        key={`about-${entity}-${view?.id ?? DEFAULT_VIEW}`}
        id="record-layout-about"
        keys={layout.about}
        available={availableProps}
        labelOf={propLabel}
        max={MAX_ABOUT_PROPERTIES}
        min={1}
        minLabel={t('recordLayout.lastAbout')}
        canEdit={canEdit}
        busy={busy}
        onChange={(about) => setLayout({ ...layout, about })}
      />

      {canEdit ? (
        <div className="layout-foot">
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => setLayout(defaultRecordLayout(entity))}
            disabled={busy}
            data-testid="record-layout-reset"
          >
            {t('recordLayout.reset')}
          </button>
          <p className="ui-help">{t('recordLayout.privacyHelp')}</p>
        </div>
      ) : (
        <p className="ui-help">{t('common.adminOnly')}</p>
      )}
      <StatusLine status={status} />
    </div>
  );
}

/**
 * Ajustes de una tarjeta de app: la URL que sirve su contenido y el secreto con
 * el que se firma cada pedido (solo owner y admins lo ven y lo cambian).
 */
function AppCardSettings({
  card,
  canEdit,
  busy,
  onUrl,
}: {
  card: RecordCustomCard;
  canEdit: boolean;
  busy: boolean;
  onUrl: (url: string) => void;
}) {
  const t = useTranslations('crm');
  const [urlError, setUrlError] = useState(false);
  const [secret, setSecret] = useState<string | null>(null);
  const [secretBusy, setSecretBusy] = useState(false);
  const [secretError, setSecretError] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);
  const urlId = `rl-ccard-url-${card.id}`;

  async function loadSecret(rotate: boolean) {
    setSecretBusy(true);
    setSecretError(false);
    const res = await fetch(
      rotate ? '/api/crm/app-cards/secret' : `/api/crm/app-cards/secret?card=${encodeURIComponent(card.id)}`,
      rotate ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ card: card.id }) } : { cache: 'no-store' },
    ).catch(() => null);
    const body = res?.ok ? ((await res.json().catch(() => null)) as { secret?: string } | null) : null;
    setSecretBusy(false);
    setConfirmRotate(false);
    if (body?.secret) setSecret(body.secret);
    else setSecretError(true);
  }

  return (
    <div className="rl-ccard-app" data-testid={`record-layout-ccard-app-${card.id}`}>
      <div className="ui-field">
        <label className="label" htmlFor={urlId}>
          {t('recordLayout.cardUrl')}
        </label>
        <input
          id={urlId}
          className="input"
          type="url"
          inputMode="url"
          defaultValue={card.url ?? ''}
          maxLength={MAX_CARD_URL}
          placeholder="https://"
          disabled={!canEdit || busy}
          aria-invalid={urlError || !card.url || undefined}
          aria-describedby={`${urlId}-help`}
          data-testid={`record-layout-ccard-url-${card.id}`}
          onBlur={(e) => {
            const raw = e.target.value.trim();
            if (raw === (card.url ?? '')) return;
            const url = cleanAppCardUrl(raw);
            if (!url) {
              setUrlError(true);
              return;
            }
            setUrlError(false);
            onUrl(url);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') e.currentTarget.blur();
            if (e.key === 'Escape') {
              e.stopPropagation();
              e.currentTarget.value = card.url ?? '';
              setUrlError(false);
              e.currentTarget.blur();
            }
          }}
        />
        <p className={urlError ? 'ui-error' : 'ui-help'} id={`${urlId}-help`} role={urlError ? 'alert' : undefined}>
          {urlError ? t('recordLayout.cardUrlInvalid') : t('recordLayout.appCardUrlHelp')}
        </p>
      </div>
      {canEdit && (
        <div className="ui-field rl-ccard-secret">
          <span className="label">{t('recordLayout.appCardSecret')}</span>
          {secret ? (
            <input
              className="input rl-ccard-secret-value"
              readOnly
              value={secret}
              aria-label={t('recordLayout.appCardSecret')}
              onFocus={(e) => e.currentTarget.select()}
              data-testid={`record-layout-ccard-secret-${card.id}`}
            />
          ) : null}
          <div className="rl-create-row">
            {!secret && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => void loadSecret(false)}
                disabled={secretBusy}
                data-testid={`record-layout-ccard-secret-show-${card.id}`}
              >
                {t('recordLayout.appCardSecretShow')}
              </button>
            )}
            {confirmRotate ? (
              <span
                className="rl-confirm"
                role="group"
                aria-label={t('recordLayout.appCardSecretRotate')}
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    setConfirmRotate(false);
                  }
                }}
              >
                <span className="ui-help">{t('recordLayout.appCardSecretRotateConfirm')}</span>
                <button
                  type="button"
                  className="btn btn-danger btn-sm"
                  onClick={() => void loadSecret(true)}
                  disabled={secretBusy}
                  autoFocus
                  data-testid={`record-layout-ccard-secret-rotate-confirm-${card.id}`}
                >
                  {t('recordLayout.appCardSecretRotate')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmRotate(false)}>
                  {t('recordLayout.cancel')}
                </button>
              </span>
            ) : (
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setConfirmRotate(true)}
                disabled={secretBusy}
                data-testid={`record-layout-ccard-secret-rotate-${card.id}`}
              >
                {t('recordLayout.appCardSecretRotate')}
              </button>
            )}
          </div>
          <p className={secretError ? 'ui-error' : 'ui-help'} role={secretError ? 'alert' : undefined}>
            {secretError ? t('errors.generic') : t('recordLayout.appCardSecretHelp')}
          </p>
        </div>
      )}
    </div>
  );
}
