'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { useRouter } from '@/i18n/navigation';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import PersonalLinesNotice, { type PersonalLine } from './PersonalLinesNotice';
import type { GroupsPerson, NumberDto } from '@/lib/groups';
import LineAccess from './LineAccess';
import PersonPicker from './PersonPicker';
import LineGroups from './LineGroups';
import type { LineGroupDto } from '@/lib/groups-line-groups';
import type { ConnectState, ProviderKind } from '@/lib/groups-provider';
import type { LineElsewhere, OlderLine } from '@/lib/groups-line-twins';
import { Modal, api, useErrorText, useToast } from './ui';
import PairByPhone from './wa/PairByPhone';
import WaProfileDialog from './wa/WaProfileDialog';
import WaBlockedDialog from './wa/WaBlockedDialog';
import WaPrivacyDialog from './wa/WaPrivacyDialog';
import MenuSelect from '@/components/ui/MenuSelect';
import { LINE_COLORS } from '@/lib/line-colors';
import LineDot from './LineDot';
import { useLineLabel, useLineLabelWords } from './useLineLabel';
import { lineLabel } from '@/lib/line-label';
import { useRelativeTime } from './relative-time';
import { parseDbUtc } from '@/lib/utils';
import { useMounted } from '@/components/ui/useMounted';
import { lineWarmup } from '@/lib/groups-warmup';

/** Estado de la conexión y, si el número está conectado en otra línea, dónde (lib/groups-line-twins.ts). */
type ConnectView = ConnectState & { elsewhere?: LineElsewhere; older?: OlderLine[] };

const FIELDS: Record<ProviderKind, Array<{ key: string; secret?: boolean; placeholder?: string; optional?: boolean }>> = {
  cloud: [
    { key: 'phoneNumberId', placeholder: '123456789012345' },
    { key: 'accessToken', secret: true },
    { key: 'appSecret', secret: true },
    { key: 'verifyToken', secret: true },
    { key: 'wabaId', optional: true, placeholder: '102290129340398' },
  ],
  waha: [
    { key: 'baseUrl', placeholder: 'https://waha.example.com' },
    { key: 'apiKey', secret: true },
    { key: 'session', optional: true, placeholder: 'default' },
  ],
  evolution: [
    { key: 'baseUrl', placeholder: 'https://evolution.example.com' },
    { key: 'apiKey', secret: true },
    { key: 'session', optional: true, placeholder: 'acme' },
  ],
  managed: [],
  sample: [],
  fake: [],
};

/** Credenciales propias (Meta, WAHA, Evolution, demo): van bajo "Conexión avanzada" cuando hay QR administrado. */
const ADVANCED: ProviderKind[] = ['cloud', 'waha', 'evolution', 'fake'];

/** Columnas de la tabla que ordenan (el encabezado o, en el teléfono, el menú Orden). */
type SortKey = 'name' | 'number' | 'owner' | 'status' | 'last' | 'chats';
const SORT_KEYS: SortKey[] = ['name', 'number', 'owner', 'status', 'last', 'chats'];
/** Orden por estado: primero lo que hay que mirar (error, desconectada), al final las conectadas. */
const STATUS_ORDER: Record<string, number> = { error: 0, disconnected: 1, pending: 2, qr: 3, connected: 4 };

function compareLines(a: NumberDto, b: NumberDto, key: SortKey, ownerText: (n: NumberDto) => string): number {
  const text = (x: string, y: string) => x.localeCompare(y, undefined, { sensitivity: 'base', numeric: true });
  if (key === 'name') return text(a.name, b.name);
  if (key === 'number') return text(a.phone, b.phone);
  if (key === 'owner') return text(ownerText(a), ownerText(b));
  if (key === 'status') return (STATUS_ORDER[a.status] ?? 9) - (STATUS_ORDER[b.status] ?? 9);
  if (key === 'last') return (a.stats?.lastMessageAt ?? '').localeCompare(b.stats?.lastMessageAt ?? '');
  return (a.stats?.openChats ?? 0) - (b.stats?.openChats ?? 0);
}

/** Quién le cambia el nombre a una línea: quien la administra (el servidor lo vuelve a mirar). Las de muestra no. */
const canRename = (n: NumberDto) => Boolean(n.canManage) && n.provider !== 'sample';

/** Tono del estado (un punto y el texto, sin placa): conectada, con problemas o esperando. */
function statusTone(n: NumberDto): 'ok' | 'bad' | 'warn' | 'none' {
  if (n.provider === 'sample') return 'none';
  return n.status === 'connected' ? 'ok' : n.status === 'error' || n.status === 'disconnected' ? 'bad' : 'warn';
}

/**
 * Números conectados: agregar (API oficial de Meta, WAHA, Evolution API),
 * conectar con QR, ver la URL del webhook, traer los grupos, desconectar y
 * borrar. Las credenciales se escriben y no se vuelven a mostrar.
 */
/** Qué líneas lista la tabla: lo decide el servidor, la lista no cambia por esto. */
export type LinesScope = { kind: 'personal' } | { kind: 'solo' } | { kind: 'admin'; workspace: string } | { kind: 'member'; workspace: string };

export default function NumbersSettings({
  initial,
  providers,
  canEdit,
  isAdmin = canEdit,
  openNew,
  reconnect = null,
  focus = null,
  openProfile = null,
  people = [],
  teams = [],
  me = '',
  initialGroups = [],
  scope = null,
  strandedLines = [],
}: {
  /** Líneas que quien mira dejó en su espacio personal, ahora oculto (lib/personal-space.ts). */
  strandedLines?: PersonalLine[];
  /** Qué líneas ve quien mira, decidido en el servidor (espacio personal, admin o member del workspace). */
  scope?: LinesScope | null;
  /** Grupos de líneas: todos para un admin; para los demás, los que tienen alguna línea que ven. */
  initialGroups?: LineGroupDto[];
  /** Quien mira: su nombre no hace falta en la columna Dueño ("Vos"). */
  me?: string;
  /** Owner o admin: administra todas las líneas y cambia dueños. Si no, solo las suyas (`canManage`). */
  isAdmin?: boolean;
  initial: NumberDto[];
  people?: GroupsPerson[];
  teams?: Array<{ id: string; name: string }>;
  providers: ProviderKind[];
  /** Puede agregar líneas (admins, o members con permiso para conectar números). */
  canEdit: boolean;
  openNew: boolean;
  /** Llega desde el aviso "se cayó la línea" de la bandeja: abre la conexión (QR) de ese número. */
  reconnect?: string | null;
  /** Línea a abrir en la lista (el aviso de "recibe con demora" de la bandeja: desconectar y volver a vincular). */
  focus?: string | null;
  /**
   * Ctrl+Alt+P en la bandeja (el perfil de WhatsApp Web): abre el perfil de esa línea, o de la primera que lo tenga
   * si esa no (sin permiso, sin conectar o sin perfil en su proveedor).
   */
  openProfile?: string | null;
}) {
  const t = useTranslations('groups');
  // Los nombres de las líneas como en el selector de la bandeja (lib/line-label.ts).
  const lineText = useLineLabel();
  const lineWords = useLineLabelWords();
  const errText = useErrorText();
  const router = useRouter();
  const [toast, showToast] = useToast();
  const [numbers, setNumbers] = useState(initial);
  const [groups, setGroups] = useState(initialGroups);
  const [adding, setAdding] = useState(openNew && canEdit);
  const [connecting, setConnecting] = useState<NumberDto | null>(() => (reconnect ? (initial.find((n) => n.id === reconnect && n.canManage && n.fullControl) ?? null) : null));
  // Número recién agregado: si se cierra el QR sin escanear, no queda uno "esperando".
  const [freshId, setFreshId] = useState<string | null>(null);
  const [removing, setRemoving] = useState<NumberDto | null>(null);
  const [disconnecting, setDisconnecting] = useState<NumberDto | null>(null);
  const [editing, setEditing] = useState<NumberDto | null>(null);
  const [accessFor, setAccessFor] = useState<NumberDto | null>(null);
  const [profileFor, setProfileFor] = useState<NumberDto | null>(() => {
    if (!openProfile) return null;
    const ok = (n: NumberDto) => n.canManage && n.caps.profile && n.status === 'connected';
    return initial.find((n) => n.id === openProfile && ok(n)) ?? initial.find(ok) ?? null;
  });
  const tp = useTranslations('inboxWa.profile');
  const [ownerFilter, setOwnerFilter] = useState('');
  const owners = people.filter((p) => numbers.some((n) => n.ownerId === p.id));
  const [blockedFor, setBlockedFor] = useState<NumberDto | null>(null);
  const tb = useTranslations('inboxWa.blockedList');
  const [privacyFor, setPrivacyFor] = useState<NumberDto | null>(null);
  const tpv = useTranslations('inboxWa.privacySettings');

  const syncStatus = useCallback((id: string, status: ConnectState['status']) => {
    setNumbers((list) => (list.some((x) => x.id === id && x.status !== status) ? list.map((x) => (x.id === id ? { ...x, status } : x)) : list));
  }, []);

  const reload = useCallback(async () => {
    const [res, gr] = await Promise.all([api<{ numbers: NumberDto[] }>('/api/groups/numbers?stats=1'), api<{ groups: LineGroupDto[] }>('/api/groups/line-groups')]);
    if (res.data) setNumbers(res.data.numbers);
    if (gr.data) setGroups(gr.data.groups);
  }, []);

  // Buscar, ordenar y abrir el detalle de una línea: estado de la pantalla, sin pedidos al servidor.
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<{ key: SortKey; dir: 'asc' | 'desc' } | null>(null);
  const [openId, setOpenId] = useState<string | null>(reconnect ?? focus ?? profileFor?.id ?? null);
  const [focusId, setFocusId] = useState<string | null>(null);
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const tableRef = useRef<HTMLTableElement>(null);

  const ownerText = useCallback((n: NumberDto) => (n.ownerId && n.ownerId === me ? t('lines.ownerYou') : n.ownerName || t('lines.noOwner')), [me, t]);
  const statusText = useCallback((n: NumberDto) => (n.provider === 'sample' ? t('sample.badge') : t(`numberStatus.${n.status}`)), [t]);

  // La tabla va por grupo de líneas, en el orden de los grupos; las líneas sin grupo, al final. La búsqueda y el
  // orden se aplican dentro de cada grupo.
  const sections = useMemo(() => {
    const q = query.trim().toLowerCase();
    // Por número solo si lo escrito parece un teléfono: "Ventas 2" no trae cada línea con un 2 en el número.
    const digits = /^[\d\s()+.-]+$/.test(q) ? q.replace(/\D/g, '') : '';
    const matches = (n: NumberDto) =>
      !q ||
      n.name.toLowerCase().includes(q) ||
      (digits.length > 0 && n.phone.includes(digits)) ||
      statusText(n).toLowerCase().includes(q) ||
      ownerText(n).toLowerCase().includes(q) ||
      t(`providers.${n.provider}.name`).toLowerCase().includes(q);
    const shown = numbers.filter((n) => (!ownerFilter || n.ownerId === ownerFilter) && matches(n));
    const sorted = sort ? [...shown].sort((a, b) => compareLines(a, b, sort.key, ownerText) * (sort.dir === 'asc' ? 1 : -1)) : shown;
    const known = new Set(groups.map((g) => g.id));
    const out = groups.map((g) => ({ id: g.id, name: g.name, lines: sorted.filter((n) => n.groupId === g.id) })).filter((s) => s.lines.length > 0);
    const loose = sorted.filter((n) => !n.groupId || !known.has(n.groupId));
    return { grouped: out, loose, count: shown.length, ids: [...out.flatMap((g) => g.lines), ...loose].map((n) => n.id) };
  }, [numbers, groups, ownerFilter, query, sort, ownerText, statusText, t]);

  // Una sola fila entra con Tab (la última que tuvo el foco); las flechas pasan a las demás.
  const tabId = focusId && sections.ids.includes(focusId) ? focusId : sections.ids[0];
  const toggleSort = (key: SortKey) => setSort((s) => (s?.key !== key ? { key, dir: key === 'last' || key === 'chats' ? 'desc' : 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));
  const toggleOpen = (id: string) => setOpenId((cur) => (cur === id ? null : id));
  const focusRow = (id: string) => tableRef.current?.querySelector<HTMLElement>(`tr[data-row-id="${id}"]`)?.focus();

  // Teclado en la tabla: ↑/↓ pasan de una línea a otra, Enter abre o cierra el detalle, Esc lo cierra y F2 cambia el
  // nombre. Solo con el foco en la fila: lo que se escribe en un campo o un menú de la fila no la mueve.
  function onRowKey(e: KeyboardEvent<HTMLTableRowElement>, n: NumberDto) {
    if (e.target !== e.currentTarget) return;
    const rows = [...(tableRef.current?.querySelectorAll<HTMLElement>('tr.gr-number-row') ?? [])];
    const i = rows.indexOf(e.currentTarget);
    const go = (j: number) => rows[Math.max(0, Math.min(rows.length - 1, j))]?.focus();
    if (e.key === 'ArrowDown') go(i + 1);
    else if (e.key === 'ArrowUp') go(i - 1);
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(rows.length - 1);
    else if (e.key === 'Enter' || e.key === ' ') toggleOpen(n.id);
    else if (e.key === 'Escape' && openId === n.id) setOpenId(null);
    else if (e.key === 'F2' && canRename(n)) setRenamingId(n.id);
    else return;
    e.preventDefault();
  }
  // Un clic en la fila abre el detalle; los controles de la fila (dueño, cambiar nombre) y los menús que abren en un
  // portal hacen lo suyo.
  function onRowClick(e: MouseEvent<HTMLTableRowElement>, n: NumberDto) {
    const target = e.target as HTMLElement;
    if (!e.currentTarget.contains(target)) return;
    if (target.closest('button:not([data-row-toggle]), a, input, select, textarea')) return;
    toggleOpen(n.id);
  }

  // Cambiar el nombre en la fila: se guarda al salir del campo o con Enter (si cambió); Esc lo deja como estaba.
  async function saveName(n: NumberDto, name: string | null, refocus: boolean) {
    setRenamingId(null);
    // Con Enter o Esc el foco vuelve a la fila; al salir con un clic queda donde la persona hizo clic.
    if (refocus) requestAnimationFrame(() => focusRow(n.id));
    if (name === null || name === n.name) return;
    setNumbers((list) => list.map((x) => (x.id === n.id ? { ...x, name } : x)));
    const res = await api<NumberDto>(`/api/groups/numbers/${n.id}`, { method: 'PATCH', body: { name } });
    if (!res.data) {
      setNumbers((list) => list.map((x) => (x.id === n.id ? { ...x, name: n.name } : x)));
      return showToast(errText(res.error), true);
    }
    showToast(t('common.saved'));
    router.refresh();
  }

  // Grupo de la línea: lo elige un admin en la fila y se guarda en el acto.
  async function setGroup(n: NumberDto, groupId: string) {
    const res = await api<NumberDto>(`/api/groups/numbers/${n.id}`, { method: 'PATCH', body: { groupId: groupId || null } });
    if (!res.data) return showToast(errText(res.error), true);
    setNumbers((list) => list.map((x) => (x.id === n.id ? { ...x, groupId: groupId || null } : x)));
    void reload();
    router.refresh();
  }
  const groupOptions = useMemo(() => [{ value: '', label: t('lineGroups.noGroup') }, ...groups.map((g) => ({ value: g.id, label: g.name }))], [groups, t]);

  // El estado cambia solo (el teléfono se desvincula, el gateway se cae): la lista se refresca cada 10 s.
  useEffect(() => {
    const id = setInterval(() => {
      if (document.visibilityState === 'visible' && !connecting) void reload();
    }, 10_000);
    return () => clearInterval(id);
  }, [reload, connecting]);

  async function act(n: NumberDto, action: 'disconnect' | 'sync') {
    const res = await api<{ groups?: number }>(`/api/groups/numbers/${n.id}/connect`, { body: { action } });
    if (!res.data) return showToast(errText(res.error), true);
    if (action === 'sync') showToast(t('numbers.synced', { n: res.data.groups ?? 0 }));
    void reload();
    router.refresh();
  }

  // 0: todo el historial que guardó el servidor de WhatsApp (lo normal); si no, los últimos N de cada chat.
  const [perChat, setPerChat] = useState(0);
  async function reimport(n: NumberDto) {
    const res = await api(`/api/groups/numbers/${n.id}/connect`, { body: { action: 'import', perChat } });
    if (!res.data) return showToast(errText(res.error), true);
    showToast(t('wa.reimportStarted'));
  }

  // Color de la línea: se guarda en el acto y la bandeja lo toma al volver (router.refresh).
  async function setColor(n: NumberDto, color: string) {
    const prev = n.color;
    setNumbers((list) => list.map((x) => (x.id === n.id ? { ...x, color: color as NumberDto['color'] } : x)));
    const res = await api<NumberDto>(`/api/groups/numbers/${n.id}`, { method: 'PATCH', body: { color } });
    if (!res.data) {
      setNumbers((list) => list.map((x) => (x.id === n.id ? { ...x, color: prev } : x)));
      return showToast(errText(res.error), true);
    }
    router.refresh();
  }
  // Dueño de la línea: lo elige un admin en la misma fila y se guarda en el acto.
  const [ownerBusy, setOwnerBusy] = useState('');
  // Asignar dueño de una vez a las líneas sin dueño: escribe solo al tocar el botón, una línea por pedido (mismos permisos y registro).
  const unowned = useMemo(() => numbers.filter((n) => !n.ownerId), [numbers]);
  const [bulkOwner, setBulkOwner] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  async function assignUnowned() {
    const person = people.find((p) => p.id === bulkOwner);
    if (!person || bulkBusy) return;
    setBulkBusy(true);
    let done = 0;
    let failed: string | null = null;
    for (const n of unowned) {
      const res = await api<NumberDto>(`/api/groups/numbers/${n.id}`, { method: 'PATCH', body: { ownerId: person.id } });
      if (res.data) done++;
      else failed = res.error ?? 'error';
    }
    setBulkBusy(false);
    setBulkOwner('');
    await reload();
    if (failed && !done) return showToast(errText(failed), true);
    showToast(t('lines.bulkOwnerSaved', { name: person.name || person.email, count: done }), Boolean(failed));
  }
  async function setOwner(n: NumberDto, ownerId: string) {
    setOwnerBusy(n.id);
    const res = await api<NumberDto>(`/api/groups/numbers/${n.id}`, { method: 'PATCH', body: { ownerId: ownerId || null } });
    setOwnerBusy('');
    if (!res.data) return showToast(errText(res.error), true);
    const saved = res.data;
    setNumbers((list) => list.map((x) => (x.id === n.id ? { ...x, ...saved } : x)));
    showToast(saved.ownerName ? t('lines.ownerSaved', { name: saved.ownerName, line: lineText(n) }) : t('lines.ownerCleared', { line: lineText(n) }));
    router.refresh();
  }
  const colorOptions = [
    { value: '', label: t('numbers.colorNone'), lead: <span className="gr-line-dot is-none" aria-hidden="true" /> },
    ...LINE_COLORS.map((c) => ({ value: c, label: t(`numbers.colors.${c}`), lead: <LineDot color={c} /> })),
  ];

  // Tabla: desde cuándo está en su estado y hace cuánto fue el último mensaje (hora relativa, sin contenido).
  // Las horas dependen del reloj y la zona del navegador: se escriben después de montar (sin desajuste al hidratar).
  const mounted = useMounted();
  const rel = useRelativeTime();
  const locale = useLocale();
  const recent = (iso: string) => Date.now() - parseDbUtc(iso).getTime() < 7 * 86_400_000;
  const shortDate = (iso: string) => parseDbUtc(iso).toLocaleDateString(locale, { day: 'numeric', month: 'short' });
  const longDate = (iso: string) => (!mounted ? undefined : parseDbUtc(iso).toLocaleString(locale, { dateStyle: 'medium', timeStyle: 'short' }));
  const fresh = (iso: string) => Date.now() - parseDbUtc(iso).getTime() < 60_000;
  const since = (iso: string) => (!mounted ? '' : fresh(iso) ? t('numbers.sinceNow') : recent(iso) ? t('numbers.sinceRel', { time: rel(iso) }) : t('numbers.sinceDate', { date: shortDate(iso) }));
  const ago = (iso: string) => (!mounted ? '' : fresh(iso) ? t('numbers.lastNow') : recent(iso) ? t('numbers.lastAgo', { time: rel(iso) }) : shortDate(iso));

  async function remove() {
    if (!removing) return;
    const res = await api(`/api/groups/numbers/${removing.id}`, { method: 'DELETE' });
    setRemoving(null);
    if (!res.data) return showToast(errText(res.error), true);
    void reload();
  }

  return (
    <div className="ui-fields">
      <div className="gr-detail-head">
        <p className="ui-help">{t('numbers.intro')}</p>
        {!canEdit && <p className="ui-help">{t('numbers.adminOnly')}</p>}
        {canEdit && !isAdmin && (
          <p className="ui-help" data-testid="numbers-member-note">
            {t('numbers.memberNote')}
          </p>
        )}
        {canEdit && (
          <button type="button" className="btn btn-primary" onClick={() => setAdding(true)}>
            {t('numbers.add')}
          </button>
        )}
      </div>
      <p className="ui-help" data-testid="lines-owner-help">
        {t(isAdmin ? 'lines.ownerExplainAdmin' : 'lines.ownerExplain')}
      </p>
      {strandedLines.length > 0 && <PersonalLinesNotice initial={strandedLines} canMove={canEdit} onMoved={() => void reload()} />}
      {scope && (
        <p className="gr-lines-scope" data-testid="lines-scope" data-scope={scope.kind}>
          {scope.kind === 'personal'
            ? t('lines.scopePersonal')
            : scope.kind === 'solo'
              ? t('lines.scopeSolo')
              : scope.kind === 'admin'
                ? t('lines.scopeAdmin', { workspace: scope.workspace })
                : t('lines.scopeMember', { workspace: scope.workspace })}
        </p>
      )}
      {isAdmin && unowned.length > 0 && people.length > 1 && (
        <div className="gr-bulk-owner" data-testid="lines-bulk-owner">
          <span className="gr-bulk-owner-text">{t('lines.bulkOwnerCount', { count: unowned.length })}</span>
          <PersonPicker
            testId="lines-bulk-owner-pick"
            label={t('lines.bulkOwnerPick')}
            value={bulkOwner}
            people={people}
            onChange={setBulkOwner}
            noneLabel={t('lines.bulkOwnerChoose')}
            searchLabel={t('lines.ownerSearch')}
            emptyLabel={t('lines.ownerNoMatch')}
          />
          <button type="button" className="btn btn-sm" disabled={!bulkOwner || bulkBusy} onClick={() => void assignUnowned()} data-testid="lines-bulk-owner-apply">
            {bulkBusy ? t('lines.bulkOwnerSaving') : t('lines.bulkOwnerApply', { count: unowned.length })}
          </button>
        </div>
      )}
      {numbers.length > 0 && (
        <div className="gr-numbers-toolbar">
          <input
            type="search"
            className="input gr-numbers-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && query) {
                e.preventDefault();
                setQuery('');
              }
            }}
            placeholder={t('numbers.searchPlaceholder')}
            aria-label={t('numbers.searchLabel')}
            data-testid="numbers-search"
          />
          {owners.length > 0 && (
            <MenuSelect
              testId="lines-owner-filter"
              label={t('lines.filterOwner')}
              value={ownerFilter}
              onChange={setOwnerFilter}
              options={[{ value: '', label: t('lines.allOwners') }, ...owners.map((p) => ({ value: p.id, label: p.name || p.email }))]}
            />
          )}
          {/* En el teléfono la cabecera no se ve: el orden se elige acá. */}
          <span className="gr-numbers-sort-mobile">
            <MenuSelect
              testId="numbers-sort-mobile"
              label={t('numbers.sortLabel')}
              value={sort ? `${sort.key}:${sort.dir}` : ''}
              onChange={(v) => {
                const [key, dir] = v.split(':') as [SortKey, 'asc' | 'desc'];
                setSort(v ? { key, dir } : null);
              }}
              options={[
                { value: '', label: t('numbers.sortDefault') },
                ...SORT_KEYS.map((k) => ({ value: `${k}:${k === 'last' || k === 'chats' ? 'desc' : 'asc'}`, label: t(`numbers.sortCol.${k}`) })),
              ]}
            />
          </span>
        </div>
      )}
      {numbers.length === 0 ? (
        <p className="ui-help">{t('numbers.empty')}</p>
      ) : sections.count === 0 ? (
        <p className="ui-help" data-testid="numbers-no-match">
          {t('numbers.noMatch')}
        </p>
      ) : (
        // Una tabla que scrollea en su caja con la cabecera fija. Cada línea es un <tbody>: su fila de una sola línea
        // y, al abrirla, el detalle debajo (estado, avisos, historial y acciones). En el teléfono cada fila es un
        // renglón compacto (styles/groups.css), sin scroll lateral.
        <div className="table-wrap gr-grid-wrap gr-numbers-wrap" data-testid="numbers-table-wrap">
          <table className="table gr-grid gr-numbers-table" data-testid="numbers-table" ref={tableRef}>
            <thead>
              <tr>
                {(['name', 'number', 'owner', 'status', 'last', 'chats'] as const).map((k) => {
                  const on = sort?.key === k ? sort.dir : null;
                  const label = k === 'name' ? t('numbers.colLine') : k === 'number' ? t('numbers.colNumber') : k === 'owner' ? t('lines.owner') : k === 'status' ? t('numbers.colStatus') : k === 'last' ? t('numbers.colLastMessage') : t('numbers.colOpenChats');
                  return (
                    <th key={k} scope="col" className={`gr-numbers-col-${k}${k === 'chats' ? ' num' : ''}`} aria-sort={on === 'asc' ? 'ascending' : on === 'desc' ? 'descending' : undefined}>
                      <button type="button" className="gr-gt-sort" onClick={() => toggleSort(k)} title={t('numbers.sortBy', { col: label })} data-testid={`numbers-sort-${k}`}>
                        {label}
                        <span className="gr-gt-arrow" aria-hidden="true">
                          {on === 'asc' ? '↑' : on === 'desc' ? '↓' : ''}
                        </span>
                      </button>
                    </th>
                  );
                })}
                <th scope="col" className="gr-numbers-col-open">
                  <span className="sr-only">{t('numbers.detail')}</span>
                </th>
              </tr>
            </thead>
            {[...sections.grouped, ...(sections.loose.length ? [{ id: '', name: sections.grouped.length ? t('lineGroups.ungrouped') : '', lines: sections.loose }] : [])].map((section) => (
              <Fragment key={section.id || 'loose'}>
                {section.name && (
                  <tbody className="gr-number-grouphead" data-testid="numbers-group-head">
                    <tr>
                      <td colSpan={7}>{section.name}</td>
                    </tr>
                  </tbody>
                )}
                {section.lines.map((n) => {
                  const open = openId === n.id;
                  const warnings = [n.lastError ? errText(n.lastError) : '', n.archiveSyncBroken && n.provider !== 'sample' ? t('wa.archiveBroken') : '', n.deliveryDelay ? t('wa.lineDelayedHere') : ''].filter(Boolean);
                  const tone = statusTone(n);
                  const tabbable = tabId === n.id;
                  return (
                    <tbody key={n.id} className={`gr-number${open ? ' is-open' : ''}`} data-number-id={n.id}>
                      <tr
                        className="gr-number-row"
                        data-row-id={n.id}
                        data-testid="line-row"
                        tabIndex={tabbable ? 0 : -1}
                        aria-expanded={open}
                        aria-controls={open ? `line-detail-${n.id}` : undefined}
                        onFocus={(e) => e.target === e.currentTarget && setFocusId(n.id)}
                        onClick={(e) => onRowClick(e, n)}
                        onKeyDown={(e) => onRowKey(e, n)}
                      >
                        <th scope="row" className="gr-number-line">
                          <div className="gr-number-main">
                            {renamingId === n.id ? (
                              <RenameField name={n.name} label={t('numbers.nameOf', { name: n.name })} hint={t('numbers.renameHint')} onDone={(v, refocus) => void saveName(n, v, refocus)} />
                            ) : (
                              <>
                                <strong className="gr-number-name" data-testid="line-name" title={n.name}>
                                  <LineDot color={n.color} />
                                  <span className="gr-number-name-text">{lineLabel(n).name || lineWords.unnamed}</span>
                                </strong>
                                {canRename(n) && (
                                  <button type="button" className="gr-number-iconbtn gr-number-rename" onClick={() => setRenamingId(n.id)} aria-label={t('numbers.renameOf', { name: n.name })} title={t('numbers.renameOf', { name: n.name })} data-testid="line-rename-btn">
                                    <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                      <path d="M10.5 2.5l3 3L6 13H3v-3z" />
                                    </svg>
                                  </button>
                                )}
                              </>
                            )}
                            {n.visibility === 'restricted' && (
                              <span className="gr-number-lock" role="img" aria-label={t('lines.restrictedTag')} title={t('lines.restrictedTag')} data-testid="line-restricted-tag">
                                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" aria-hidden="true">
                                  <rect x="3" y="7" width="10" height="7" rx="1" />
                                  <path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
                                </svg>
                              </span>
                            )}
                          </div>
                        </th>
                        <td className="gr-number-cell gr-number-phone" data-testid="line-phone">
                          {n.phone ? (
                            <span className="gr-number-phone-text">+{n.phone}</span>
                          ) : (
                            <span className="ui-help" title={t('numbers.noPhone')}>
                              <span aria-hidden="true">—</span>
                              <span className="sr-only">{t('numbers.noPhone')}</span>
                            </span>
                          )}
                        </td>
                        <td className="gr-number-cell gr-number-owner" data-testid="line-owner-cell">
                          {isAdmin ? (
                            <PersonPicker
                              testId="line-owner"
                              label={t('lines.ownerOf', { name: lineText(n) })}
                              value={n.ownerId ?? ''}
                              people={people}
                              onChange={(v) => void setOwner(n, v)}
                              noneLabel={t('lines.noOwner')}
                              searchLabel={t('lines.ownerSearch')}
                              emptyLabel={t('lines.ownerNoMatch')}
                              help={t('lines.ownerHelp')}
                              busy={ownerBusy === n.id}
                            />
                          ) : (
                            <span className={n.ownerName ? 'gr-number-owner-text' : 'ui-help gr-number-owner-text'} data-testid="line-owner-name">
                              {ownerText(n)}
                            </span>
                          )}
                        </td>
                        <td className="gr-number-cell gr-number-status-cell" data-testid="line-status">
                          <span className="gr-status" data-tone={tone} title={n.provider !== 'sample' && n.statusSince ? `${since(n.statusSince)}${longDate(n.statusSince) ? ` · ${longDate(n.statusSince)}` : ''}` : undefined}>
                            <span className="gr-status-mark" aria-hidden="true" />
                            <span>{statusText(n)}</span>
                          </span>
                          {warnings.length > 0 && (
                            <span className="gr-number-warn" data-tone={n.lastError ? 'bad' : 'warn'} role="img" aria-label={t('numbers.warningLabel', { text: warnings.join(' ') })} title={warnings.join('\n')} data-testid="line-warning">
                              <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                                <path d="M8 2.5 14 13H2z" />
                                <path d="M8 6.5v3M8 11.5v.01" />
                              </svg>
                            </span>
                          )}
                        </td>
                        <td className="gr-number-cell gr-number-last" data-testid="line-last-message">
                          {n.stats?.lastMessageAt ? (
                            <time dateTime={n.stats.lastMessageAt} title={longDate(n.stats.lastMessageAt)}>
                              {ago(n.stats.lastMessageAt)}
                            </time>
                          ) : (
                            // Una raya en vez de repetir "Sin mensajes" en cada fila: el texto queda en el título y para lectores.
                            <span className="ui-help" title={t('numbers.noMessages')}>
                              <span aria-hidden="true">—</span>
                              <span className="sr-only">{t('numbers.noMessages')}</span>
                            </span>
                          )}
                        </td>
                        <td className="gr-number-cell gr-number-chats num" data-testid="line-open-chats">
                          {n.stats?.openChats ?? 0}
                        </td>
                        <td className="gr-number-open">
                          <button type="button" className="gr-number-iconbtn gr-number-chevron" tabIndex={-1} data-row-toggle="" aria-expanded={open} aria-label={t('numbers.openDetail', { name: n.name })} data-testid="line-open">
                            <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                              <path d="M4.5 6.5 8 10l3.5-3.5" />
                            </svg>
                          </button>
                        </td>
                      </tr>
                      {open && (
                        <tr className="gr-number-detail-row">
                          <td
                            colSpan={7}
                            id={`line-detail-${n.id}`}
                            onKeyDown={(e) => {
                              // Esc dentro del detalle lo cierra y vuelve a la fila (si un menú abierto no lo usó antes).
                              if (e.key !== 'Escape' || e.defaultPrevented || !e.currentTarget.contains(e.target as Node)) return;
                              e.preventDefault();
                              setOpenId(null);
                              focusRow(n.id);
                            }}
                          >
                            <div className="gr-number-detail" data-testid="line-detail">
                              <dl className="gr-number-facts">
                                <div>
                                  <dt>{t('numbers.colStatus')}</dt>
                                  <dd data-testid="line-status-detail">
                                    {statusText(n)}
                                    {n.provider !== 'sample' && n.statusSince && (
                                      <>
                                        {' '}
                                        <span data-testid="line-status-since" title={longDate(n.statusSince)}>
                                          {since(n.statusSince)}
                                        </span>
                                      </>
                                    )}
                                  </dd>
                                </div>
                                <div>
                                  <dt>{t('numbers.provider')}</dt>
                                  <dd>
                                    {t(`providers.${n.provider}.name`)}
                                    {n.phone ? ` · +${n.phone}` : ''}
                                  </dd>
                                </div>
                                <div>
                                  <dt>{t('numbers.colLastMessage')}</dt>
                                  <dd>{n.stats?.lastMessageAt ? ago(n.stats.lastMessageAt) : t('numbers.noMessages')}</dd>
                                </div>
                                <div>
                                  <dt>{t('numbers.colOpenChats')}</dt>
                                  <dd>{n.stats?.openChats ?? 0}</dd>
                                </div>
                                {isAdmin && groups.length > 0 && (
                                  <div>
                                    <dt>{t('numbers.detailGroup')}</dt>
                                    <dd>
                                      <MenuSelect
                                        className={`gr-line-group-select${n.groupId ? '' : ' is-none'}`}
                                        testId="line-group-select"
                                        label={t('lineGroups.groupOf', { name: lineText(n) })}
                                        value={n.groupId ?? ''}
                                        onChange={(v) => void setGroup(n, v)}
                                        options={groupOptions}
                                      />
                                    </dd>
                                  </div>
                                )}
                                {n.canManage && (
                                  <div>
                                    <dt>{t('numbers.color')}</dt>
                                    <dd>
                                      <MenuSelect className="gr-line-color-select" testId="line-color-select" label={t('numbers.color')} value={n.color} onChange={(v) => void setColor(n, v)} options={colorOptions} />
                                    </dd>
                                  </div>
                                )}
                              </dl>
                              {n.lastError && <p className="ui-error">{errText(n.lastError)}</p>}
                              {n.archiveSyncBroken && n.provider !== 'sample' && (
                                <p className="gr-banner is-warn" role="status" data-testid="line-archive-broken">
                                  {t('wa.archiveBroken')}
                                </p>
                              )}
                              {n.status === 'connected' && !n.caps.archiveSync && n.provider !== 'sample' && (
                                <p className="ui-help" data-testid="line-archive-unsupported">
                                  {t('wa.archiveUnsupported')}
                                </p>
                              )}
                              {n.deliveryDelay && (
                                <p className="gr-banner is-warn" role="status" data-testid="line-delivery-delayed">
                                  {t('wa.lineDelayedHere')}
                                </p>
                              )}
                              {/* Línea recién vinculada: cuántos mensajes masivos por día sugerimos mientras se calienta. */}
                              {(() => {
                                const w = mounted && n.status === 'connected' ? lineWarmup(n) : null;
                                return w ? (
                                  <p className="ui-help" data-testid="line-warmup-note">
                                    {t('numbers.warmup', { n: w.perDay, date: shortDate(w.endsAt) })}
                                  </p>
                                ) : null;
                              })()}
                              {/* Qué historial trae cada tipo de conexión, sin prometer lo que el proveedor no da. */}
                              {n.provider !== 'sample' && n.provider !== 'fake' && (
                                <p className="ui-help" data-testid="line-history-note">
                                  {t(n.provider === 'cloud' ? 'wa.historyNoneCloud' : n.provider === 'waha' ? 'wa.historyNoneWaha' : 'wa.historyLinked')}
                                </p>
                              )}
                              {n.canManage && (
                                <div className="gr-number-actions">
                                  {/* Un admin de Lines en una línea ajena (sin control completo): color, traer grupos y nombre. El QR,
                                      conectar, desconectar, importar, con quién se comparte, servidor y borrar son del dueño o de un
                                      admin del workspace (el servidor responde 403). */}
                                  {n.fullControl && n.provider !== 'sample' && (
                                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConnecting(n)} data-testid="line-connect-btn">
                                      {n.status === 'connected' ? t('numbers.status') : n.status === 'disconnected' || n.status === 'error' ? t('numbers.reconnect') : t('numbers.connect')}
                                    </button>
                                  )}
                                  {/* El perfil de WhatsApp de la línea (foto, nombre e info), como Ajustes › Perfil. */}
                                  {n.caps.profile && n.status === 'connected' && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setProfileFor(n)} data-testid="line-profile-btn">
                                      {tp('open')}
                                    </button>
                                  )}
                                  {n.caps.groups && n.status === 'connected' && n.provider !== 'sample' && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => void act(n, 'sync')} data-testid="line-sync-btn">
                                      {t('numbers.sync')}
                                    </button>
                                  )}
                                  {/* Contactos bloqueados de la línea, como Ajustes › Privacidad de WhatsApp (la Cloud API no bloquea). */}
                                  {n.status === 'connected' && n.provider !== 'cloud' && n.provider !== 'sample' && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setBlockedFor(n)} data-testid="line-blocked-btn">
                                      {tb('open')}
                                    </button>
                                  )}
                                  {/* Ajustes › Privacidad de WhatsApp de la línea (Evolution, el QR administrado y el falso). */}
                                  {n.status === 'connected' && (n.provider === 'evolution' || n.provider === 'managed' || n.provider === 'fake') && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setPrivacyFor(n)} data-testid="line-privacy-btn">
                                      {tpv('open')}
                                    </button>
                                  )}
                                  {n.fullControl && (n.provider === 'managed' || n.provider === 'evolution') && n.status === 'connected' && (
                                    <span className="gr-reimport" title={t('wa.reimportHelp')}>
                                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reimport(n)}>
                                        {t('wa.reimport')}
                                      </button>
                                      <span className="gr-reimport-label" aria-hidden="true">
                                        {t('wa.perChat')}
                                      </span>
                                      <MenuSelect
                                        label={t('wa.perChat')}
                                        value={String(perChat)}
                                        onChange={(v) => setPerChat(Number(v))}
                                        options={[0, 20, 50, 100, 200].map((v) => ({ value: String(v), label: v === 0 ? t('wa.perChatAll') : String(v) }))}
                                      />
                                    </span>
                                  )}
                                  {canRename(n) && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setRenamingId(n.id)} data-testid="line-rename-detail">
                                      {t('numbers.rename')}
                                    </button>
                                  )}
                                  {n.fullControl && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setAccessFor(n)} data-testid="line-access-btn">
                                      {t('lines.access')}
                                    </button>
                                  )}
                                  {n.fullControl && n.provider !== 'sample' && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(n)} data-testid="line-edit-btn">
                                      {t('numbers.edit')}
                                    </button>
                                  )}
                                  {n.fullControl && n.provider !== 'sample' && n.status === 'connected' && (
                                    <button type="button" className="btn btn-ghost btn-sm" onClick={() => setDisconnecting(n)} data-testid="line-disconnect-btn">
                                      {t('numbers.disconnect')}
                                    </button>
                                  )}
                                  {n.fullControl && (
                                    <button type="button" className="btn btn-ghost btn-sm gr-danger" onClick={() => setRemoving(n)} data-testid="line-delete-btn">
                                      {n.provider === 'sample' ? t('sample.clear') : t('common.delete')}
                                    </button>
                                  )}
                                </div>
                              )}
                              {n.canManage && !n.fullControl && (
                                <p className="ui-help" data-testid="line-owner-only-note">
                                  {t('numbers.ownerOnlyControls')}
                                </p>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </tbody>
                  );
                })}
              </Fragment>
            ))}
          </table>
        </div>
      )}
      {/* Qué historial trae vincular: una vez para toda la tabla (el detalle de cada línea dice el de su conexión). */}
      {numbers.some((n) => n.provider === 'managed' || n.provider === 'evolution') && (
        <p className="ui-help gr-numbers-foot" data-testid="numbers-history-note">
          {t('numbers.historyOnce')}
        </p>
      )}

      {isAdmin && (
        <LineGroups
          groups={groups}
          numbers={numbers}
          people={people}
          teams={teams}
          notify={showToast}
          onChanged={(next) => {
            if (next) setGroups(next);
            void reload();
            router.refresh();
          }}
        />
      )}
      <NumberForm
        open={adding || !!editing}
        editing={editing}
        providers={providers}
        onClose={() => {
          setAdding(false);
          setEditing(null);
        }}
        onSaved={(n, isNew) => {
          setAdding(false);
          setEditing(null);
          void reload();
          if (isNew) {
            setFreshId(n.id);
            setConnecting(n);
          } else showToast(t('common.saved'));
        }}
      />
      <LineAccess
        // "Solo un admin la pasa a otra persona" es para un member dueño; un admin dueño ve la nota común (con su nombre).
        isOwner={!isAdmin && Boolean(accessFor?.ownerId) && accessFor?.ownerId === me}
        groupName={groups.find((g) => g.id === accessFor?.groupId)?.name ?? ''}
        number={accessFor}
        people={people}
        teams={teams}
        onClose={() => setAccessFor(null)}
        onSaved={(n) => {
          setNumbers((list) => list.map((x) => (x.id === n.id ? { ...x, ...n } : x)));
          setAccessFor(null);
          showToast(t('common.saved'));
          router.refresh();
        }}
      />
      <WaProfileDialog open={!!profileFor} api={`/api/groups/profile?number=${encodeURIComponent(profileFor?.id ?? '')}`} onClose={() => setProfileFor(null)} />
      <ConnectModal
        number={connecting}
        onStatus={syncStatus}
        onClose={async (connected) => {
          const n = connecting;
          setConnecting(null);
          setFreshId(null);
          // QR administrado sin escanear: se borra el número y su instancia en el servidor.
          if (n && !connected && n.id === freshId && n.provider === 'managed') {
            await api(`/api/groups/numbers/${n.id}`, { method: 'DELETE' });
          }
          void reload();
          router.refresh();
        }}
      />
      <WaBlockedDialog open={!!blockedFor} api={`/api/groups/blocked?number=${encodeURIComponent(blockedFor?.id ?? '')}`} onClose={() => setBlockedFor(null)} />
      <WaPrivacyDialog open={!!privacyFor} api={`/api/groups/privacy?number=${encodeURIComponent(privacyFor?.id ?? '')}`} onClose={() => setPrivacyFor(null)} />
      <ConfirmDialog
        open={!!removing}
        title={removing?.provider === 'sample' ? t('sample.clearTitle') : t('numbers.deleteTitle')}
        body={removing?.provider === 'sample' ? t('sample.clearBody') : removing?.provider === 'managed' ? t('numbers.deleteBodyManaged') : t('numbers.deleteBody')}
        confirmLabel={removing?.provider === 'sample' ? t('sample.clear') : t('common.delete')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={() => void remove()}
        onCancel={() => setRemoving(null)}
      />
      <ConfirmDialog
        open={!!disconnecting}
        title={t('numbers.disconnectTitle', { name: disconnecting?.name ?? '' })}
        body={t('numbers.disconnectBody')}
        confirmLabel={t('numbers.disconnect')}
        cancelLabel={t('common.cancel')}
        danger
        onConfirm={() => {
          const n = disconnecting;
          setDisconnecting(null);
          if (n) void act(n, 'disconnect');
        }}
        onCancel={() => setDisconnecting(null)}
      />
      {toast}
    </div>
  );
}

/** El nombre de la línea como campo, en su fila: Enter o salir del campo guarda, Esc cancela. */
function RenameField({ name, label, hint, onDone }: { name: string; label: string; hint: string; onDone: (name: string | null, refocus: boolean) => void }) {
  const [value, setValue] = useState(name);
  const ref = useRef<HTMLInputElement>(null);
  const done = useRef(false);
  useEffect(() => {
    ref.current?.focus();
    ref.current?.select();
  }, []);
  const finish = (next: string | null, refocus: boolean) => {
    if (done.current) return;
    done.current = true;
    onDone(next, refocus);
  };
  return (
    <input
      ref={ref}
      className="input gr-number-rename-input"
      value={value}
      maxLength={80}
      aria-label={label}
      title={hint}
      data-testid="line-name-input"
      onChange={(e) => setValue(e.target.value)}
      onClick={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          finish(value.trim() || null, true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          finish(null, true);
        }
      }}
      onBlur={() => finish(value.trim() || null, false)}
    />
  );
}

function NumberForm({
  open,
  editing,
  providers,
  onClose,
  onSaved,
}: {
  open: boolean;
  editing: NumberDto | null;
  providers: ProviderKind[];
  onClose: () => void;
  onSaved: (n: NumberDto, isNew: boolean) => void;
}) {
  const t = useTranslations('groups');
  const errText = useErrorText();
  const [provider, setProvider] = useState<ProviderKind>('waha');
  const hasManaged = providers.includes('managed');
  const advanced = hasManaged ? providers.filter((p) => ADVANCED.includes(p)) : providers;
  const [name, setName] = useState('');
  const [config, setConfig] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!open) return;
    setProvider(editing?.provider ?? (providers.includes('managed') ? 'managed' : providers.includes('waha') ? 'waha' : providers[0]));
    setName(editing?.name ?? '');
    setConfig(editing ? Object.fromEntries(Object.entries(editing.settings).filter(([, v]) => v).map(([k, v]) => [k, String(v)])) : {});
    setError('');
  }, [open, editing, providers]);

  // Sin control completo (un admin de Lines en una línea ajena): solo el nombre; el servidor y las credenciales no.
  const nameOnly = Boolean(editing && !editing.fullControl);
  async function submit() {
    setBusy(true);
    setError('');
    const res = editing
      ? await api<NumberDto>(`/api/groups/numbers/${editing.id}`, { method: 'PATCH', body: nameOnly ? { name } : { name, config } })
      : await api<NumberDto>('/api/groups/numbers', { body: { name, provider, config } });
    setBusy(false);
    if (!res.data) return setError(errText(res.error));
    onSaved(res.data, !editing);
  }

  return (
    <Modal
      open={open}
      wide
      title={nameOnly ? t('numbers.renameTitle') : editing ? t('numbers.editTitle') : t('numbers.addTitle')}
      onClose={onClose}
      onSubmit={() => void submit()}
      busy={busy}
      foot={
        <>
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            {t('common.cancel')}
          </button>
          <button type="submit" className="btn btn-primary" aria-busy={busy || undefined}>
            {editing ? t('common.save') : provider === 'managed' ? t('numbers.showQr') : t('numbers.addAndConnect')}
          </button>
        </>
      }
    >
      <div className="ui-fields">
        {!editing && (
          <fieldset className="gr-provider-pick">
            <legend className="label">{t('numbers.provider')}</legend>
            {hasManaged && (
              <label className={`gr-provider${provider === 'managed' ? ' is-on' : ''}`}>
                <input type="radio" name="provider" value="managed" checked={provider === 'managed'} onChange={() => setProvider('managed')} />
                <span>
                  <strong>
                    {t('providers.managed.name')} <span className="gr-recommended">{t('numbers.recommended')}</span>
                  </strong>
                  <span className="ui-help">{t('providers.managed.desc')}</span>
                </span>
              </label>
            )}
            {hasManaged ? (
              <details className="gr-advanced" open={provider !== 'managed' || undefined}>
                <summary>{t('numbers.advanced')}</summary>
                <div className="gr-provider-pick">
                  {advanced.map((p) => (
                    <ProviderOption key={p} p={p} provider={provider} setProvider={setProvider} />
                  ))}
                </div>
              </details>
            ) : (
              advanced.map((p) => <ProviderOption key={p} p={p} provider={provider} setProvider={setProvider} />)
            )}
          </fieldset>
        )}
        {!nameOnly && provider === 'managed' && <p className="gr-banner is-warn">{t('numbers.managedTips')}</p>}
        {!nameOnly && (provider === 'waha' || provider === 'evolution') && <p className="gr-banner is-warn">{t('numbers.bridgeRisk')}</p>}
        {!nameOnly && provider === 'cloud' && <p className="gr-banner">{t('numbers.cloudLimits')}</p>}
        <label className="ui-field">
          <span className="label">{t('numbers.name')}</span>
          <input className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={t('numbers.namePlaceholder')} />
        </label>
        {!nameOnly && FIELDS[provider].map((f) => (
          <label key={f.key} className="ui-field">
            <span className="label">
              {t(`numbers.fields.${f.key}`)}
              {f.optional ? ` ${t('numbers.optional')}` : ''}
            </span>
            <input
              className="input"
              type={f.secret ? 'password' : 'text'}
              autoComplete="off"
              value={config[f.key] ?? ''}
              onChange={(e) => setConfig({ ...config, [f.key]: e.target.value })}
              placeholder={f.secret && editing?.configured[f.key] ? t('numbers.keepSecret') : f.placeholder}
              required={!f.optional && !(f.secret && editing?.configured[f.key])}
            />
          </label>
        ))}
        {!nameOnly && provider === 'cloud' && <p className="ui-help">{t('numbers.cloudHelp')}</p>}
        {!nameOnly && (provider === 'waha' || provider === 'evolution') && <p className="ui-help">{t(`numbers.${provider}Help`)}</p>}
        {!nameOnly && provider === 'fake' && <p className="ui-help">{t('providers.fake.desc')}</p>}
        {error && (
          <p className="ui-error" role="alert">
            {error}
          </p>
        )}
      </div>
    </Modal>
  );
}

function ProviderOption({ p, provider, setProvider }: { p: ProviderKind; provider: ProviderKind; setProvider: (p: ProviderKind) => void }) {
  const t = useTranslations('groups');
  return (
    <label className={`gr-provider${provider === p ? ' is-on' : ''}`}>
      <input type="radio" name="provider" value={p} checked={provider === p} onChange={() => setProvider(p)} />
      <span>
        <strong>{t(`providers.${p}.name`)}</strong>
        <span className="ui-help">{t(`providers.${p}.desc`)}</span>
      </span>
    </label>
  );
}

/** WhatsApp cambia el QR cada ~20 s; si nadie lo escanea en 2 minutos, se pide uno nuevo a mano. */
const QR_STALE_MS = 120_000;

function ConnectModal({
  number,
  onClose: close,
  onStatus,
}: {
  number: NumberDto | null;
  onClose: (connected: boolean) => void;
  onStatus: (id: string, status: ConnectState['status']) => void;
}) {
  const t = useTranslations('groups');
  const router = useRouter();
  const errText = useErrorText();
  const [state, setState] = useState<ConnectView | null>(null);
  const [twinBusy, setTwinBusy] = useState(false);
  // Mover acá y borrar esta copia borran una línea con sus chats: piden confirmación en el mismo diálogo.
  const [twinAsk, setTwinAsk] = useState<'move' | 'remove' | null>(null);
  // Recién vinculada y el número ya tenía una línea caída en este workspace: unirla pide confirmación.
  const [olderAsk, setOlderAsk] = useState(false);
  // Vincular igual aunque el número esté conectado en otra línea (la persona lo eligió).
  const [force, setForce] = useState(false);
  const [error, setError] = useState('');
  const [webhookUrl, setWebhookUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [qrAt, setQrAt] = useState<number | null>(null);
  const [startedAt, setStartedAt] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  // QR administrado: al conectar se traen los grupos solos.
  const managed = number?.provider === 'managed';
  const [synced, setSynced] = useState<{ busy: boolean; n: number | null; error: string }>({ busy: false, n: null, error: '' });
  const syncStarted = useRef(false);
  const onClose = () => close(state?.status === 'connected');
  // La fila de la lista (detrás del diálogo) sigue el mismo estado.
  const status = state?.status;
  useEffect(() => {
    if (number && status) onStatus(number.id, status);
  }, [number, status, onStatus]);

  useEffect(() => {
    if (!number) return;
    setWebhookUrl('');
    setCopied(false);
    setForce(false);
    setTwinAsk(null);
    setOlderAsk(false);
    syncStarted.current = false;
    setSynced({ busy: false, n: null, error: '' });
    // El webhook del servidor administrado lo registramos nosotros: no hace falta mostrarlo.
    if (number.provider === 'managed') return;
    void api<{ webhookUrl: string | null }>(`/api/groups/numbers/${number.id}`).then((r) => setWebhookUrl(r.data?.webhookUrl ?? ''));
  }, [number]);

  useEffect(() => {
    if (!number || !managed || state?.status !== 'connected' || syncStarted.current) return;
    syncStarted.current = true;
    setSynced({ busy: true, n: null, error: '' });
    void api<{ groups?: number }>(`/api/groups/numbers/${number.id}/connect`, { body: { action: 'sync' } }).then((r) =>
      setSynced({ busy: false, n: r.data ? (r.data.groups ?? 0) : null, error: r.data ? '' : errText(r.error) }),
    );
  }, [number, managed, state?.status, errText]);

  // Conectar (o reconectar con "Probar de nuevo" / "QR nuevo"): arranca la sesión y registra el webhook.
  useEffect(() => {
    if (!number) return;
    setState(null);
    setError('');
    setQrAt(null);
    setStartedAt(Date.now());
    void api<ConnectView>(`/api/groups/numbers/${number.id}/connect`, { body: { action: 'connect', ...(force ? { force: true } : {}) } }).then((r) => {
      if (r.data) setState(r.data);
      else setError(errText(r.error));
    });
  }, [number, errText, attempt, force]);

  // El mismo número conectado en otra línea: traerla acá, borrar esta copia o (sin acceso a la otra) vincular igual.
  async function moveHere() {
    if (!number) return;
    setTwinBusy(true);
    const r = await api<ConnectView>(`/api/groups/numbers/${number.id}/connect`, { body: { action: 'move_here' } });
    setTwinBusy(false);
    setTwinAsk(null);
    if (r.data) setState(r.data);
    else setError(errText(r.error));
  }
  // Unir con la línea anterior: la de antes (con su nombre, acceso y configuración) toma la conexión y los chats de
  // esta pasan a ella; esta se borra. La lista se vuelve a pedir al cerrar.
  async function mergeIntoOlder(older: OlderLine) {
    if (!number) return;
    setTwinBusy(true);
    const r = await api<ConnectView>(`/api/groups/numbers/${older.id}/connect`, { body: { action: 'move_here', twin: number.id } });
    setTwinBusy(false);
    setOlderAsk(false);
    if (!r.data) return setError(errText(r.error));
    close(true);
  }
  async function removeHere() {
    if (!number) return;
    setTwinBusy(true);
    const r = await api(`/api/groups/numbers/${number.id}`, { method: 'DELETE' });
    setTwinBusy(false);
    setTwinAsk(null);
    if (r.error) return setError(errText(r.error));
    close(false);
  }

  // Mientras espera el escaneo, consulta el estado (y el QR nuevo) cada 2 s; con la pestaña oculta
  // no consulta y, al volver, consulta en el acto. Ya conectado (o con error), deja de consultar.
  const waiting = !!number && !!state && state.status !== 'connected' && state.status !== 'error' && !state.elsewhere;
  useEffect(() => {
    if (!waiting || !number) return;
    let alive = true;
    const poll = async () => {
      if (document.visibilityState !== 'visible') return;
      const r = await api<ConnectView>(`/api/groups/numbers/${number.id}/connect`);
      if (!alive) return;
      if (r.data) setState(r.data);
      setNow(Date.now());
    };
    const id = setInterval(poll, 2000);
    const onVisible = () => void poll();
    document.addEventListener('visibilitychange', onVisible);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener('visibilitychange', onVisible);
    };
  }, [number, waiting]);

  const qr = state?.qr ?? '';
  useEffect(() => {
    if (qr) setQrAt(Date.now());
  }, [qr]);
  const stale = state?.status === 'qr' && now - startedAt > QR_STALE_MS;
  const retry = () => setAttempt((n) => n + 1);
  const scanAnyway = () => {
    setForce(true);
    retry();
  };
  const twin = state?.elsewhere;
  const twinWs = twin ? (twin.personal ? t('wa.personalWorkspace') : (twin.workspace ?? '')) : '';
  const twinNamed = !!twin && (twin.personal || twin.workspace !== null);
  // La otra línea es de este workspace: se unen (sin "otro workspace" en el texto).
  const twinSame = !!twin?.sameWorkspace && !!twin.line;
  const older = state?.status === 'connected' && !twin ? state.older?.[0] : undefined;

  return (
    <Modal
      open={!!number}
      title={number ? t('numbers.connectTitle', { name: number.name }) : ''}
      onClose={onClose}
      foot={
        managed && state?.status === 'connected' ? (
          <>
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              {t('common.close')}
            </button>
            <button type="button" className="btn btn-primary" disabled={synced.busy} onClick={() => {
                // La bandeja pudo quedar en caché vacía (se vio antes de conectar): se pide de nuevo.
                router.push('/app/lines/inbox');
                router.refresh();
              }}>
              {t('numbers.openInbox')}
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-primary" onClick={onClose}>
            {state?.status === 'connected' ? t('numbers.done') : t('common.close')}
          </button>
        )
      }
    >
      <div className="ui-fields" aria-live="polite">
        {error ? (
          <div className="ui-fields">
            <p className="ui-error" role="alert">
              {error}
            </p>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={retry}>
                {t('numbers.tryAgain')}
              </button>
            </div>
          </div>
        ) : !state ? (
          <p className="ui-help">{t('numbers.connecting')}</p>
        ) : twin ? (
          <div className="ui-fields" data-testid="line-twin">
            <p className="gr-banner is-warn" role="status">
              {twinSame
                ? state.status === 'connected'
                  ? t('numbers.twinSameConnected', { line: twin.line ?? '' })
                  : t('numbers.twinSameDropped', { line: twin.line ?? '' })
                : state.status === 'connected'
                ? twinNamed
                  ? t('numbers.twinConnected', { workspace: twinWs })
                  : t('numbers.twinConnectedHidden')
                : twin.canMove
                  ? t('numbers.twinDropped', { workspace: twinWs })
                  : twinNamed
                    ? t('numbers.twinDroppedNoMove', { workspace: twinWs })
                    : t('numbers.twinDroppedHidden')}
            </p>
            {twinAsk ? (
              <div className="ui-fields" data-testid="line-twin-confirm">
                <p className="ui-help">
                  {twinAsk === 'move'
                    ? twinSame
                      ? t('numbers.twinMergeBody', { line: twin.line ?? '', name: number?.name ?? '' })
                      : t('wa.moveBody', { workspace: twinWs })
                    : number?.provider === 'managed'
                      ? t('numbers.deleteBodyManaged')
                      : t('numbers.deleteBody')}
                </p>
                <div className="gr-twin-actions">
                  <button type="button" className="btn btn-primary btn-sm" disabled={twinBusy} onClick={() => void (twinAsk === 'move' ? moveHere() : removeHere())}>
                    {twinAsk === 'move' ? (twinSame ? t('numbers.twinMerge') : t('numbers.twinMoveHere')) : t('numbers.twinRemoveHere')}
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" disabled={twinBusy} onClick={() => setTwinAsk(null)}>
                    {t('common.cancel')}
                  </button>
                </div>
              </div>
            ) : (
            <div className="gr-twin-actions">
              {twin.canMove && (
                <button type="button" className="btn btn-primary btn-sm" disabled={twinBusy} onClick={() => setTwinAsk('move')} data-testid="line-twin-move">
                  {twinSame ? t('numbers.twinMerge') : t('numbers.twinMoveHere')}
                </button>
              )}
              {twin.canMove && state.status === 'connected' ? (
                <button type="button" className="btn btn-secondary btn-sm" disabled={twinBusy} onClick={() => setTwinAsk('remove')}>
                  {twinSame ? t('numbers.twinRemoveHere') : t('numbers.twinKeepThere', { workspace: twinWs })}
                </button>
              ) : (
                <button type="button" className="btn btn-secondary btn-sm" disabled={twinBusy} onClick={() => setTwinAsk('remove')}>
                  {t('numbers.twinRemoveHere')}
                </button>
              )}
              {!twin.canMove && state.status !== 'connected' && (
                <button type="button" className="btn btn-ghost btn-sm" disabled={twinBusy} onClick={scanAnyway}>
                  {t('numbers.twinScanAnyway')}
                </button>
              )}
            </div>
            )}
          </div>
        ) : state.status === 'connected' ? (
          <div className="ui-fields">
            <p className="gr-banner is-ok" role="status">
              {t('numbers.connected', { phone: state.phone ? `+${state.phone}` : '' })}
            </p>
            {managed && (
              <p className="ui-help" role="status">
                {synced.busy ? t('numbers.syncing') : synced.error ? synced.error : synced.n !== null ? t('numbers.syncedAuto', { n: synced.n }) : ''}
              </p>
            )}
            {older && (
              <div className="ui-fields" data-testid="line-older">
                <p className="gr-banner is-warn" role="status">
                  {t('numbers.olderFound', { line: older.name })}
                </p>
                {olderAsk && <p className="ui-help">{t('numbers.olderMergeBody', { line: older.name })}</p>}
                <div className="gr-twin-actions">
                  {olderAsk ? (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" disabled={twinBusy} onClick={() => void mergeIntoOlder(older)} data-testid="line-older-confirm">
                        {t('numbers.twinMerge')}
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" disabled={twinBusy} onClick={() => setOlderAsk(false)}>
                        {t('common.cancel')}
                      </button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-primary btn-sm" disabled={twinBusy} onClick={() => setOlderAsk(true)} data-testid="line-older-merge">
                      {t('numbers.olderMerge', { line: older.name })}
                    </button>
                  )}
                </div>
              </div>
            )}
          </div>
        ) : state.qr ? (
          <div className="gr-qr">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={state.qr} alt={t('numbers.qrAlt')} width={220} height={220} />
            <ol className="gr-steps">
              <li>{t('numbers.qr1')}</li>
              <li>{t('numbers.qr2')}</li>
              <li>{t('numbers.qr3')}</li>
            </ol>
            <p className="ui-help">
              {t('numbers.qrRefresh')} {qrAt ? t('numbers.qrUpdated', { s: Math.max(0, Math.round((now - qrAt) / 1000)) }) : ''}
            </p>
            {stale && (
              <button type="button" className="btn btn-secondary btn-sm" onClick={retry}>
                {t('numbers.newQr')}
              </button>
            )}
            {managed && <p className="ui-help gr-qr-note">{t('numbers.managedTips')}</p>}
            {number && (
              <PairByPhone
                request={async (phone) => {
                  const r = await api<{ code: string }>(`/api/groups/numbers/${number.id}/connect`, { body: { action: 'pair', phone } });
                  return r.data ? { code: r.data.code } : { error: r.error ?? 'generic' };
                }}
              />
            )}
          </div>
        ) : state.status === 'disconnected' || state.status === 'error' ? (
          <div className="ui-fields">
            <p className="gr-banner is-warn" role="status">
              {t('numbers.disconnectedBanner')}
            </p>
            <div>
              <button type="button" className="btn btn-secondary btn-sm" onClick={retry}>
                {t('numbers.newQr')}
              </button>
            </div>
          </div>
        ) : (
          <p className="ui-help">{t('numbers.waiting')}</p>
        )}
        {webhookUrl && (
          <div className="ui-field">
            <span className="label">{t('numbers.webhookUrl')}</span>
            <p className="gr-invite-link">
              <input className="input gr-mono" readOnly value={webhookUrl} onFocus={(e) => e.target.select()} aria-label={t('numbers.webhookUrl')} />
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => {
                  void navigator.clipboard?.writeText(webhookUrl).catch(() => null);
                  setCopied(true);
                }}
              >
                {copied ? t('common.copied') : t('common.copy')}
              </button>
            </p>
            <span className="ui-help">{number?.provider === 'cloud' ? t('numbers.webhookCloud') : t('numbers.webhookBridge')}</span>
          </div>
        )}
      </div>
    </Modal>
  );
}
