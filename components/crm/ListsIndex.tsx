'use client';

import { useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import { useTranslations } from 'next-intl';
import { useKeyShortcut } from '@/components/app/QuickModal';
import { Link, useRouter } from '@/i18n/navigation';
import ListForm from './ListForm';
import type { RuleField } from './listRuleFields';
import PageHeader from '@/components/ui/PageHeader';
import EmptyState from '@/components/ui/EmptyState';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import FolderPickerDialog, { type PickerFolder } from '@/components/ui/FolderPickerDialog';
import {
  ALL_FOLDERS,
  UNFILED,
  ancestorIds,
  canNestIn,
  childFolders,
  folderCounts,
  folderPath,
  folderTree,
  moveTargets,
  resolveFolderKey,
  rollupCounts,
  rowsInFolder,
  sortFolders,
  type FolderKey,
} from './listFolders';
import CrmIcon from './CrmIcon';
import { listEntityOf, type ListKey, type ListObjectChoice } from '@/lib/crm-list-shared';

export interface ListRow {
  id: string;
  name: string;
  entity: string;
  kind: 'static' | 'dynamic';
  memberCount: number;
  created: string;
  /** Carpeta de la lista; null = sin carpeta. */
  folderId: string | null;
  /** En una lista de un objeto propio, el nombre del objeto (en plural). */
  objectLabel?: string;
}

export interface ListFolderOption {
  id: string;
  name: string;
  /** Carpeta que la contiene; null = primer nivel. */
  parentId: string | null;
}

interface ListsIndexProps {
  /** Título de la página: el header (título + CTA) lo arma la vista. */
  title: string;
  rows: ListRow[];
  /** Carpetas del workspace, por nombre. */
  folders: ListFolderOption[];
  /** Campos del filtro de las listas dinámicas de cada objeto (listRuleFields). */
  fields: Partial<Record<ListKey, RuleField[]>>;
  /** Los objetos propios del workspace (se pueden elegir al crear una lista). */
  objects?: ListObjectChoice[];
}

/** Carpetas plegadas en el árbol, por navegador. */
const COLLAPSED_KEY = 'crm-list-folders-collapsed';

/**
 * Index de listas, como la página de Listas de HubSpot: carpetas a la
 * izquierda (Todas, Sin carpeta y el árbol de carpetas y subcarpetas del
 * workspace, con cuántas listas ve la persona en cada una), la tabla de la
 * carpeta elegida (?folder= en la URL; arriba sus subcarpetas, después sus
 * listas) y Mover a carpeta para una lista o varias seleccionadas. La carpeta
 * abierta muestra su ruta y desde su barra recibe una subcarpeta, se mueve a
 * otra, se renombra o se borra; al borrarla, sus listas y subcarpetas suben a
 * la carpeta que la contenía. Una lista nueva se crea en la carpeta abierta.
 * El árbol se recorre con flechas (patrón tree de ARIA).
 */
export default function ListsIndex({ rows: rowsProp, folders: foldersProp, fields, objects, title }: ListsIndexProps) {
  const t = useTranslations('crm');
  const tf = useTranslations('crm.lists.folderUi');
  const router = useRouter();
  const params = useSearchParams();

  // Copia local (se mueve y renombra al instante); un refresh del server la reemplaza.
  const [rows, setRows] = useState(rowsProp);
  const [folders, setFolders] = useState(foldersProp);
  const [src, setSrc] = useState({ rowsProp, foldersProp });
  if (src.rowsProp !== rowsProp || src.foldersProp !== foldersProp) {
    setSrc({ rowsProp, foldersProp });
    setRows(rowsProp);
    setFolders(foldersProp);
  }

  const active: FolderKey = resolveFolderKey(params.get('folder'), folders);
  const activeFolder = folders.find((f) => f.id === active) ?? null;
  const shown = useMemo(() => rowsInFolder(rows, active), [rows, active]);
  const counts = useMemo(() => folderCounts(rows), [rows]);
  const totals = useMemo(() => rollupCounts(folders, counts), [folders, counts]);
  const folderName = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);
  /** Ruta de una carpeta ("Eventos / 2027"). */
  const folderLabel = (id: string) =>
    folderPath(folders, id)
      .map((f) => f.name)
      .join(' / ');
  const subfolders = activeFolder ? childFolders(folders, activeFolder.id) : [];
  const activePath = activeFolder ? folderPath(folders, activeFolder.id) : [];
  const activeParent = activePath.length > 1 ? activePath[activePath.length - 2] : null;

  // Árbol: plegadas (guardadas en el navegador) y el ítem que recibe el Tab (roving tabindex).
  const [collapsed, setCollapsed] = useState<Set<string>>(() => new Set());
  const [treeFocus, setTreeFocus] = useState<string | null>(null);
  const treeRef = useRef<HTMLUListElement>(null);
  useEffect(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(COLLAPSED_KEY) ?? '[]') as unknown;
      if (Array.isArray(saved) && saved.length) setCollapsed(new Set(saved.filter((x): x is string => typeof x === 'string')));
    } catch {
      /* sin guardado */
    }
  }, []);
  function saveCollapsed(next: Set<string>) {
    setCollapsed(next);
    try {
      localStorage.setItem(COLLAPSED_KEY, JSON.stringify([...next]));
    } catch {
      /* modo privado */
    }
  }
  // La carpeta abierta siempre se ve en el árbol: las carpetas de arriba se despliegan.
  const hiddenBy = activeFolder ? ancestorIds(folders, activeFolder.id).filter((id) => collapsed.has(id)) : [];
  if (hiddenBy.length) {
    const next = new Set(collapsed);
    for (const id of hiddenBy) next.delete(id);
    setCollapsed(next);
  }
  const treeRows = useMemo(() => folderTree(folders, collapsed), [folders, collapsed]);
  const tabStop = treeRows.some((r) => r.folder.id === treeFocus) ? treeFocus : treeRows.some((r) => r.folder.id === active) ? active : (treeRows[0]?.folder.id ?? null);

  const [showForm, setShowForm] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  // Carpeta nueva: false = cerrado; null = de primer nivel (en la columna de carpetas); un id = subcarpeta de esa (debajo de su barra).
  const [creating, setCreating] = useState<false | string | null>(false);
  const [newName, setNewName] = useState('');
  const [createError, setCreateError] = useState<string | null>(null);
  const [createBusy, setCreateBusy] = useState(false);
  // Renombrar o borrar la carpeta abierta.
  const [renaming, setRenaming] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);
  const [confirmFolderDelete, setConfirmFolderDelete] = useState(false);
  const [folderBusy, setFolderBusy] = useState(false);
  // Mover a carpeta: las listas que se mueven (null = cerrado) y el botón que abrió el diálogo.
  const [moveIds, setMoveIds] = useState<string[] | null>(null);
  // Mover una carpeta dentro de otra (o al primer nivel).
  const [moveFolderId, setMoveFolderId] = useState<string | null>(null);
  const moveOpener = useRef<HTMLElement | null>(null);
  const newFolderBtn = useRef<HTMLButtonElement>(null);
  const newSubBtn = useRef<HTMLButtonElement>(null);
  const renameBtn = useRef<HTMLButtonElement>(null);

  useKeyShortcut('c', () => setShowForm(true), !showForm);

  const errorText = (code: string | undefined) => {
    const key = `errors.${code ?? 'generic'}`;
    return t.has(key) ? t(key) : t('errors.generic');
  };

  function expand(id: string | null) {
    if (!id || !collapsed.has(id)) return;
    const next = new Set(collapsed);
    next.delete(id);
    saveCollapsed(next);
  }

  function openFolder(key: FolderKey) {
    const url = new URL(window.location.href);
    if (key === ALL_FOLDERS) url.searchParams.delete('folder');
    else url.searchParams.set('folder', key);
    // pushState: useSearchParams lo sigue y Atrás vuelve a la carpeta anterior, sin pedirle nada al server.
    window.history.pushState(null, '', url.toString());
    setSelected(new Set());
    setRenaming(false);
    // Una subcarpeta a medio crear era de la carpeta que se deja.
    if (creating) setCreating(false);
    setNotice(null);
  }

  async function remove(id: string) {
    setBusyId(id);
    await fetch(`/api/crm/lists/${id}`, { method: 'DELETE' }).catch(() => null);
    setBusyId(null);
    setConfirmingId(null);
    setSelected((s) => {
      const next = new Set(s);
      next.delete(id);
      return next;
    });
    router.refresh();
  }

  async function createFolder(name: string, parentId: string | null = null): Promise<{ id: string; name: string } | { error: string }> {
    const res = await fetch('/api/crm/list-folders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name, parentId }),
    }).catch(() => null);
    if (!res) return { error: errorText(undefined) };
    const body = (await res.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      error?: string;
    };
    if (res.status !== 201 || !body.id) return { error: errorText(body.error) };
    const folder = { id: body.id, name: body.name ?? name, parentId };
    setFolders((fs) => sortFolders([...fs, folder]));
    expand(parentId);
    return folder;
  }

  async function onCreateFolder(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || createBusy || creating === false) return;
    const parentId = creating;
    setCreateBusy(true);
    setCreateError(null);
    const res = await createFolder(name, parentId);
    setCreateBusy(false);
    if ('error' in res) {
      setCreateError(res.error);
      return;
    }
    setCreating(false);
    setNewName('');
    if (parentId) setNotice(tf('subfolderCreated', { name: res.name }));
    // El botón vuelve a montarse en el próximo render.
    requestAnimationFrame(() => (parentId ? newSubBtn : newFolderBtn).current?.focus());
    router.refresh();
  }

  function startCreate(parentId: string | null) {
    setCreating(parentId);
    setNewName('');
    setCreateError(null);
    setRenaming(false);
    setNotice(null);
  }

  function cancelCreate() {
    const parentId = creating || null;
    setCreating(false);
    setNewName('');
    setCreateError(null);
    // El botón vuelve a montarse en el próximo render.
    requestAnimationFrame(() => (parentId ? newSubBtn : newFolderBtn).current?.focus());
  }

  function startRename() {
    if (!activeFolder) return;
    setRenameValue(activeFolder.name);
    setRenameError(null);
    setCreating(false);
    setRenaming(true);
  }

  async function onRename(e: FormEvent) {
    e.preventDefault();
    if (!activeFolder || folderBusy) return;
    const name = renameValue.trim();
    if (!name) {
      setRenameError(t('errors.missing_name'));
      return;
    }
    setFolderBusy(true);
    setRenameError(null);
    const res = await fetch('/api/crm/list-folders', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: activeFolder.id, name }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { name?: string; error?: string } | undefined;
    setFolderBusy(false);
    if (!res?.ok) {
      setRenameError(errorText(body?.error));
      return;
    }
    const saved = body?.name ?? name;
    setFolders((fs) => sortFolders(fs.map((f) => (f.id === activeFolder.id ? { ...f, name: saved } : f))));
    setRenaming(false);
    requestAnimationFrame(() => renameBtn.current?.focus());
    router.refresh();
  }

  function cancelRename() {
    setRenaming(false);
    setRenameError(null);
    requestAnimationFrame(() => renameBtn.current?.focus());
  }

  async function deleteActiveFolder() {
    if (!activeFolder) return;
    setFolderBusy(true);
    const res = await fetch(`/api/crm/list-folders?id=${encodeURIComponent(activeFolder.id)}`, { method: 'DELETE' }).catch(() => null);
    setFolderBusy(false);
    setConfirmFolderDelete(false);
    if (!res || (!res.ok && res.status !== 404)) {
      setNotice(errorText(undefined));
      return;
    }
    // Sus listas y subcarpetas suben a la carpeta que la contenía (o a Sin carpeta y al primer nivel), como en el server.
    const gone = activeFolder.id;
    const up = activeParent?.id ?? null;
    const hadChildren = subfolders.length > 0;
    setFolders((fs) => fs.filter((f) => f.id !== gone).map((f) => (f.parentId === gone ? { ...f, parentId: up } : f)));
    setRows((rs) => rs.map((r) => (r.folderId === gone ? { ...r, folderId: up } : r)));
    openFolder(up ?? ALL_FOLDERS);
    setNotice(activeParent ? tf('folderDeletedIn', { parent: activeParent.name }) : hadChildren ? tf('folderDeletedTree') : tf('folderDeleted'));
    router.refresh();
  }

  async function moveFolder(id: string, parentId: string | null, label?: string) {
    const res = await fetch('/api/crm/list-folders', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, parentId }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    setMoveFolderId(null);
    if (!res?.ok) {
      setNotice(errorText(body?.error));
      return;
    }
    const name = folderName.get(id) ?? '';
    setFolders((fs) => fs.map((f) => (f.id === id ? { ...f, parentId } : f)));
    expand(parentId);
    const target = label ?? (parentId ? folderName.get(parentId) : undefined);
    setNotice(parentId && target ? tf('folderMoved', { name, folder: target }) : tf('folderMovedTop', { name }));
    requestAnimationFrame(() => moveOpener.current?.isConnected && moveOpener.current.focus());
    router.refresh();
  }

  async function moveTo(folderId: string | null, ids: string[], label?: string) {
    const res = await fetch('/api/crm/lists', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ids, folderId }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { moved?: number; error?: string } | undefined;
    if (!res?.ok) {
      setMoveIds(null);
      setNotice(errorText(body?.error));
      return;
    }
    const moving = new Set(ids);
    setRows((rs) => rs.map((r) => (moving.has(r.id) ? { ...r, folderId } : r)));
    setMoveIds(null);
    setSelected(new Set());
    const count = body?.moved ?? ids.length;
    const name = label ?? (folderId ? folderName.get(folderId) : undefined);
    setNotice(folderId && name ? tf('moved', { count, folder: name }) : tf('movedUnfiled', { count }));
    requestAnimationFrame(() => moveOpener.current?.isConnected && moveOpener.current.focus());
    router.refresh();
  }

  function openMove(ids: string[], opener: HTMLElement) {
    moveOpener.current = opener;
    setNotice(null);
    setMoveIds(ids);
  }

  function openMoveFolder(id: string, opener: HTMLElement) {
    moveOpener.current = opener;
    setNotice(null);
    setMoveFolderId(id);
  }

  const pickerFolders: PickerFolder[] = folders.map((f, i) => ({
    id: f.id,
    name: f.name,
    parentId: f.parentId,
    position: i,
  }));
  const movingRows = moveIds ? rows.filter((r) => moveIds.includes(r.id)) : [];
  // "Está acá": la carpeta donde están todas las que se mueven (si es la misma).
  const sameFolder = movingRows.length && movingRows.every((r) => r.folderId === movingRows[0].folderId) ? movingRows[0].folderId : undefined;
  // Mover una carpeta: solo a donde puede ir (ni ella, ni sus subcarpetas, ni más hondo que el tope).
  const movingFolder = moveFolderId ? (folders.find((f) => f.id === moveFolderId) ?? null) : null;
  const targetIds = movingFolder ? new Set(moveTargets(folders, movingFolder.id).map((f) => f.id)) : null;
  const folderTargets = targetIds ? pickerFolders.filter((p) => targetIds.has(p.id)) : [];

  // La columna Carpeta solo en Todas las listas: dentro de una carpeta (o en Sin carpeta) sería la misma en todas las filas.
  const showFolderCol = active === ALL_FOLDERS;
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));
  const someShownSelected = !allShownSelected && shown.some((r) => selected.has(r.id));
  function toggleAll() {
    setSelected(allShownSelected ? new Set() : new Set(shown.map((r) => r.id)));
  }
  function toggleOne(id: string) {
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }
  const selectedIds = shown.filter((r) => selected.has(r.id)).map((r) => r.id);

  const navItem = (key: FolderKey, label: string, count: number) => {
    const on = active === key;
    return (
      <li key={key}>
        <button
          type="button"
          className={`crm-lf-item${on ? ' is-active' : ''}`}
          aria-current={on ? 'page' : undefined}
          onClick={() => openFolder(key)}
          title={label}
          data-testid="list-folder-link"
          data-folder={key}
        >
          <span className="crm-lf-name">{label}</span>
          <span className="crm-lf-count" data-testid="list-folder-count">
            {count}
          </span>
        </button>
      </li>
    );
  };

  function setOpen(id: string, open: boolean) {
    if (open === !collapsed.has(id)) return;
    const next = new Set(collapsed);
    if (open) next.delete(id);
    else next.add(id);
    saveCollapsed(next);
  }

  function focusTreeItem(id: string) {
    setTreeFocus(id);
    treeRef.current?.querySelector<HTMLElement>(`[role="treeitem"][data-folder="${CSS.escape(id)}"]`)?.focus();
  }

  // Patrón tree de ARIA: arriba/abajo recorren lo visible, derecha despliega o entra, izquierda pliega o sube, Inicio y Fin; F2 renombra la abierta.
  function onTreeKey(e: KeyboardEvent<HTMLButtonElement>, id: string, hasChildren: boolean, parentId: string | null) {
    // En el teléfono las subcarpetas no van en la columna (se llega desde la tabla): solo cuentan las que se ven.
    const visible = [...(treeRef.current?.querySelectorAll<HTMLElement>('[role="treeitem"]') ?? [])].filter((el) => el.offsetParent !== null);
    const at = visible.findIndex((el) => el.dataset.folder === id);
    const go = (i: number) => {
      const id = visible[i]?.dataset.folder;
      if (id) focusTreeItem(id);
    };
    const open = hasChildren && !collapsed.has(id);
    if (e.key === 'ArrowDown') go(Math.min(at + 1, visible.length - 1));
    else if (e.key === 'ArrowUp') go(Math.max(at - 1, 0));
    else if (e.key === 'Home') go(0);
    else if (e.key === 'End') go(visible.length - 1);
    else if (e.key === 'ArrowRight') {
      if (hasChildren && !open) setOpen(id, true);
      else if (open) go(at + 1);
    } else if (e.key === 'ArrowLeft') {
      if (open) setOpen(id, false);
      else if (parentId) focusTreeItem(parentId);
    } else if (e.key === 'F2' && id === active) startRename();
    else return;
    e.preventDefault();
  }

  const createForm = (parentId: string | null) => (
    <form className={`crm-lf-create${parentId ? ' is-sub' : ''}`} onSubmit={onCreateFolder} data-testid="list-folder-create">
      {parentId && (
        <p className="crm-lf-create-hint" data-testid="list-folder-new-parent">
          <CrmIcon name="folder" />
          <span>{tf('subfolderIn', { name: folderName.get(parentId) ?? '' })}</span>
        </p>
      )}
      <label className="sr-only" htmlFor="crm-lf-new-name">
        {parentId ? tf('subfolderName') : tf('folderName')}
      </label>
      <input
        id="crm-lf-new-name"
        className="input"
        value={newName}
        placeholder={parentId ? tf('subfolderName') : tf('folderName')}
        maxLength={80}
        autoFocus
        autoComplete="off"
        onChange={(e) => setNewName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.preventDefault();
            cancelCreate();
          }
        }}
        data-testid="list-folder-new-name"
      />
      <div className="crm-lf-create-actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={!newName.trim() || createBusy} aria-busy={createBusy || undefined} data-testid="list-folder-new-save">
          {parentId ? tf('createSubfolder') : tf('createFolder')}
        </button>
        <button type="button" className="btn btn-ghost btn-sm" onClick={cancelCreate}>
          {t('common.cancel')}
        </button>
      </div>
      {createError && (
        <p className="ui-error" role="alert">
          {createError}
        </p>
      )}
    </form>
  );

  // Sin ninguna lista: el vacío grande (en Todas y en Sin carpeta). Una carpeta abierta muestra igual sus subcarpetas.
  const showBigEmpty = rows.length === 0 && !activeFolder;
  let emptyInFolder: { title: string; body: string } | null = null;
  if (!showBigEmpty && shown.length === 0 && subfolders.length === 0) {
    emptyInFolder = active === UNFILED ? { title: tf('unfiledEmptyTitle'), body: tf('unfiledEmptyBody') } : { title: tf('folderEmptyTitle'), body: tf('folderEmptyBody') };
  }
  const canSub = activeFolder ? canNestIn(folders, activeFolder.id) : false;

  const selectAllBox = (testId: string, label?: string) => (
    <input
      type="checkbox"
      className="row-check"
      checked={allShownSelected}
      ref={(el) => {
        if (el) el.indeterminate = someShownSelected;
      }}
      onChange={toggleAll}
      aria-label={label ? undefined : tf('selectAll')}
      data-testid={testId}
    />
  );

  return (
    <>
      <PageHeader
        title={title}
        description={t('record.listsDesc')}
        actions={
          <button type="button" className="btn btn-primary btn-sm" aria-expanded={showForm} onClick={() => setShowForm((v) => !v)}>
            {t('record.createList')}
            <kbd className="kbd" aria-hidden>
              C
            </kbd>
          </button>
        }
      />

      {showForm && (
        <div className="record-inline-form">
          <ListForm fields={fields} objects={objects} folderId={activeFolder?.id ?? null} onCancel={() => setShowForm(false)} />
        </div>
      )}

      <div className="crm-lists-layout">
        <nav className="crm-lf-nav" aria-label={tf('folders')} data-testid="list-folders-nav">
          <ul className="crm-lf-list" role="list">
            {navItem(ALL_FOLDERS, tf('allLists'), rows.length)}
            {navItem(UNFILED, tf('unfiled'), counts.get(null) ?? 0)}
          </ul>
          {folders.length > 0 && (
            <>
              <h2 className="crm-lf-head" id="crm-lf-tree-head">
                {tf('folders')}
              </h2>
              <ul ref={treeRef} className="crm-lf-list crm-lf-tree" role="tree" aria-labelledby="crm-lf-tree-head" data-testid="list-folders">
                {treeRows.map(({ folder: f, depth, hasChildren }) => {
                  const on = active === f.id;
                  const open = hasChildren && !collapsed.has(f.id);
                  const sibs = siblingsOf(f.parentId);
                  // Plegada, la carpeta cuenta también las listas de sus subcarpetas.
                  const count = open || !hasChildren ? (counts.get(f.id) ?? 0) : (totals.get(f.id) ?? 0);
                  return (
                    <li key={f.id} role="none" className="crm-lf-node" data-depth={depth} style={{ ['--d' as string]: depth }}>
                      <button
                        type="button"
                        role="treeitem"
                        className={`crm-lf-item${on ? ' is-active' : ''}`}
                        aria-level={depth + 1}
                        aria-setsize={sibs.length}
                        aria-posinset={sibs.findIndex((s) => s.id === f.id) + 1}
                        aria-expanded={hasChildren ? open : undefined}
                        aria-selected={on}
                        aria-current={on ? 'page' : undefined}
                        tabIndex={tabStop === f.id ? 0 : -1}
                        onFocus={() => setTreeFocus(f.id)}
                        onKeyDown={(e) => onTreeKey(e, f.id, hasChildren, f.parentId)}
                        onClick={() => openFolder(f.id)}
                        title={folderLabel(f.id)}
                        data-testid="list-folder-link"
                        data-folder={f.id}
                      >
                        {hasChildren ? (
                          <span
                            className={`crm-lf-chevron${open ? ' is-open' : ''}`}
                            aria-hidden
                            data-testid="list-folder-toggle"
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen(f.id, !open);
                            }}
                          >
                            <CrmIcon name="chevronRight" size={12} />
                          </span>
                        ) : (
                          <span className="crm-lf-chevron is-leaf" aria-hidden />
                        )}
                        <CrmIcon name="folder" />
                        <span className="crm-lf-name">{f.name}</span>
                        <span className={`crm-lf-count${open ? ' crm-lf-count-own' : ''}`} data-testid="list-folder-count">
                          {count}
                        </span>
                        {open && (
                          // En el teléfono las subcarpetas no van en la columna: ahí se ve el total de la rama.
                          <span className="crm-lf-count crm-lf-count-total" aria-hidden>
                            {totals.get(f.id) ?? 0}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {creating === null ? (
            createForm(null)
          ) : (
            <button ref={newFolderBtn} type="button" className="btn btn-ghost btn-sm crm-lf-new" onClick={() => startCreate(null)} data-testid="list-folder-new">
              <CrmIcon name="plus" />
              {tf('newFolder')}
            </button>
          )}
        </nav>

        <div className="crm-lists-main">
          {active !== ALL_FOLDERS && (
            <div className="crm-lf-bar" data-testid="list-folder-bar">
              {activeFolder && renaming ? (
                <form className="crm-lf-rename" onSubmit={onRename}>
                  <label className="sr-only" htmlFor="crm-lf-rename">
                    {tf('folderName')}
                  </label>
                  <input
                    id="crm-lf-rename"
                    className="input"
                    value={renameValue}
                    maxLength={80}
                    autoFocus
                    autoComplete="off"
                    onChange={(e) => setRenameValue(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') {
                        e.preventDefault();
                        cancelRename();
                      }
                    }}
                    data-testid="list-folder-rename-input"
                  />
                  <button type="submit" className="btn btn-primary btn-sm" disabled={folderBusy} aria-busy={folderBusy || undefined} data-testid="list-folder-rename-save">
                    {tf('renameSave')}
                  </button>
                  <button type="button" className="btn btn-ghost btn-sm" onClick={cancelRename}>
                    {t('common.cancel')}
                  </button>
                  {renameError && (
                    <p className="ui-error" role="alert">
                      {renameError}
                    </p>
                  )}
                </form>
              ) : (
                <>
                  <div className="crm-lf-heading">
                    {activePath.length > 1 && (
                      <nav aria-label={tf('path')} className="crm-lf-crumbs" data-testid="list-folder-path">
                        <ol>
                          {activePath.slice(0, -1).map((p) => (
                            <li key={p.id}>
                              <button type="button" className="crm-lf-crumb" onClick={() => openFolder(p.id)} data-testid="list-folder-crumb" data-folder={p.id}>
                                {p.name}
                              </button>
                              <CrmIcon name="chevronRight" size={12} />
                            </li>
                          ))}
                        </ol>
                      </nav>
                    )}
                    <h2 className="crm-lf-title" data-testid="list-folder-title">
                      {activeFolder ? <CrmIcon name="folder" size={16} /> : null}
                      <span>{activeFolder ? activeFolder.name : tf('unfiled')}</span>
                    </h2>
                  </div>
                  {activeFolder && (
                    <div className="crm-lf-bar-actions">
                      {canSub && (
                        <button ref={newSubBtn} type="button" className="btn btn-ghost btn-sm" onClick={() => startCreate(activeFolder.id)} aria-expanded={creating === activeFolder.id} data-testid="list-folder-new-sub">
                          <CrmIcon name="plus" />
                          {tf('newSubfolder')}
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={(e) => openMoveFolder(activeFolder.id, e.currentTarget)} data-testid="list-folder-move">
                        <CrmIcon name="folder" />
                        {tf('moveFolder')}
                      </button>
                      <button ref={renameBtn} type="button" className="btn btn-ghost btn-sm" onClick={startRename} data-testid="list-folder-rename">
                        <CrmIcon name="edit" />
                        {tf('rename')}
                      </button>
                      <button type="button" className="btn btn-ghost btn-sm crm-lf-delete" onClick={() => setConfirmFolderDelete(true)} data-testid="list-folder-delete">
                        <CrmIcon name="x" />
                        {tf('deleteFolder')}
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {activeFolder && creating === activeFolder.id && createForm(activeFolder.id)}

          {notice && (
            <p className="crm-lf-notice" role="status" data-testid="list-folder-notice">
              {notice}
            </p>
          )}

          {showBigEmpty ? (
            showForm ? null : (
              <EmptyState
                title={t('record.empty.listsTitle')}
                body={t('record.empty.listsBody')}
                action={
                  <button type="button" className="btn btn-primary" onClick={() => setShowForm(true)}>
                    {t('record.createList')}
                  </button>
                }
              />
            )
          ) : emptyInFolder ? (
            <EmptyState
              compact
              title={emptyInFolder.title}
              body={emptyInFolder.body}
              action={
                active !== UNFILED && !showForm ? (
                  <button type="button" className="btn btn-sm" onClick={() => setShowForm(true)}>
                    {t('record.createList')}
                  </button>
                ) : undefined
              }
            />
          ) : (
            <>
              {shown.length > 0 && (
                // En el teléfono la tabla son tarjetas y la cabecera no se ve: la casilla de seleccionar todo va arriba.
                <label className="crm-lists-selectall">
                  {selectAllBox('list-select-all-mobile', 'label')}
                  <span>{tf('selectAllShort', { count: shown.length })}</span>
                </label>
              )}
              <div className="table-wrap table-stack crm-lists-table">
                <table className="table crm-table">
                  <thead>
                    <tr>
                      <th className="cell-check">{shown.length > 0 && selectAllBox('list-select-all')}</th>
                      <th>{t('lists.nameLabel')}</th>
                      <th>{t('lists.object')}</th>
                      <th>{t('lists.kind')}</th>
                      {showFolderCol && <th>{tf('folder')}</th>}
                      <th className="num">{t('lists.membersTitle')}</th>
                      <th className="num cell-date">{t('lists.created')}</th>
                      <th aria-label={t('common.actions')} />
                    </tr>
                  </thead>
                  <tbody>
                    {subfolders.map((f) => (
                      <tr key={`f-${f.id}`} className="crm-lf-subrow" data-testid="list-subfolder-row" data-folder-id={f.id}>
                        <td className="cell-check" />
                        <td>
                          <button type="button" className="cell-name crm-lf-subname" onClick={() => openFolder(f.id)} data-testid="list-subfolder-open">
                            <CrmIcon name="folder" />
                            <span>{f.name}</span>
                          </button>
                        </td>
                        <td className="crm-lf-subkind">
                          <span className="muted">{tf('subfolderKind', { count: totals.get(f.id) ?? 0 })}</span>
                        </td>
                        <td className="crm-lf-subkind" />
                        <td className="num" />
                        <td className="num cell-date" />
                        <td className="table-stack-actions">
                          <div className="cell-actions">
                            <button
                              type="button"
                              className="btn btn-ghost btn-icon btn-sm row-move"
                              title={tf('moveFolder')}
                              aria-label={tf('moveFolderRow', { name: f.name })}
                              onClick={(e) => openMoveFolder(f.id, e.currentTarget)}
                              data-testid="list-subfolder-move"
                            >
                              <CrmIcon name="folder" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                    {shown.map((row) => {
                      const fname = row.folderId ? folderName.get(row.folderId) : undefined;
                      return (
                        <tr
                          key={row.id}
                          className={[busyId === row.id ? 'row-busy' : '', selected.has(row.id) ? 'is-selected' : ''].filter(Boolean).join(' ') || undefined}
                          data-testid="list-row"
                          data-list-id={row.id}
                        >
                          <td className="cell-check gr-check-col">
                            {/* El label da el área táctil de 40 px en las tarjetas del teléfono. */}
                            <label className="crm-lists-hit">
                              <input
                                type="checkbox"
                                className="row-check"
                                checked={selected.has(row.id)}
                                onChange={() => toggleOne(row.id)}
                                aria-label={row.name}
                                data-testid="list-row-check"
                              />
                            </label>
                          </td>
                          <td>
                            <Link href={`/app/crm/lists/${row.id}`} className="cell-name">
                              {row.name}
                            </Link>
                          </td>
                          <td data-label={t('lists.object')} data-testid="list-row-object" data-entity={listEntityOf(row)}>
                            {row.objectLabel ?? t(`lists.objects.${listEntityOf(row)}`)}
                          </td>
                          <td data-label={t('lists.kind')}>
                            <span className={`badge kind-${row.kind}`}>{t(`lists.${row.kind}`)}</span>
                          </td>
                          {showFolderCol && (
                            <td data-label={tf('folder')} data-testid="list-row-folder" data-folder={row.folderId ?? ''}>
                              {fname && row.folderId ? (
                                <button
                                  type="button"
                                  className="crm-lf-cell"
                                  onClick={() => openFolder(row.folderId as string)}
                                  title={folderLabel(row.folderId)}
                                  aria-label={tf('openFolder', { name: folderLabel(row.folderId) })}
                                >
                                  <CrmIcon name="folder" />
                                  <span>{fname}</span>
                                </button>
                              ) : (
                                <span className="muted">{tf('noFolder')}</span>
                              )}
                            </td>
                          )}
                          <td className="num" data-label={t('lists.membersTitle')}>
                            {row.memberCount}
                          </td>
                          <td className="num muted cell-date" data-label={t('lists.created')}>
                            {row.created}
                          </td>
                          <td className="table-stack-actions">
                            {confirmingId === row.id ? (
                              <div className="cell-actions confirm">
                                <span className="confirm-label">{t('lists.deleteConfirm')}</span>
                                <button type="button" className="btn btn-primary btn-danger btn-sm" onClick={() => remove(row.id)}>
                                  {t('common.delete')}
                                </button>
                                <button type="button" className="btn btn-ghost btn-sm" onClick={() => setConfirmingId(null)}>
                                  {t('common.cancel')}
                                </button>
                              </div>
                            ) : (
                              <div className="cell-actions">
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-icon btn-sm row-move"
                                  title={tf('moveToFolder')}
                                  aria-label={tf('moveRow', { name: row.name })}
                                  onClick={(e) => openMove([row.id], e.currentTarget)}
                                  data-testid="list-row-move"
                                >
                                  <CrmIcon name="folder" />
                                </button>
                                <button
                                  type="button"
                                  className="btn btn-ghost btn-icon btn-sm row-delete"
                                  title={t('common.delete')}
                                  aria-label={`${t('common.delete')} ${row.name}`}
                                  onClick={() => setConfirmingId(row.id)}
                                >
                                  <CrmIcon name="x" />
                                </button>
                              </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>

      {selectedIds.length > 0 && (
        <div className="bulk-bar hs-bulk crm-lf-bulk" role="toolbar" aria-label={tf('moveToFolder')} data-testid="lists-bulk-bar">
          <span className="bulk-count" data-testid="lists-bulk-count">
            {tf('selected', { count: selectedIds.length })}
          </span>
          <button type="button" className="bulk-btn" onClick={(e) => openMove(selectedIds, e.currentTarget)} data-testid="lists-bulk-move">
            {tf('moveToFolder')}
          </button>
          <button type="button" className="bulk-btn bk-clear" onClick={() => setSelected(new Set())} aria-label={tf('clearSelection')} title={tf('clearSelection')}>
            <CrmIcon name="x" />
          </button>
        </div>
      )}

      <FolderPickerDialog
        open={moveIds !== null}
        title={tf('moveTitle', { count: moveIds?.length ?? 0 })}
        testIdPrefix="list-move"
        sections={[
          {
            key: 'lists',
            folders: pickerFolders,
            current: sameFolder ? [sameFolder] : undefined,
            none: { label: tf('noFolder'), testId: 'list-move-none' },
            testId: 'list-move-folders',
          },
        ]}
        labels={{
          filter: tf('moveFilter'),
          empty: tf('moveEmpty'),
          noMatch: tf('moveNoMatch'),
          current: tf('moveCurrent'),
          newFolder: tf('newFolder'),
          folderName: tf('folderName'),
          create: tf('moveCreate'),
          close: tf('close'),
        }}
        onPick={(_section, folderId) => {
          if (moveIds) void moveTo(folderId, moveIds);
        }}
        onCreate={async (name) => {
          if (!moveIds) return;
          const res = await createFolder(name);
          if ('error' in res) return res.error;
          await moveTo(res.id, moveIds, res.name);
        }}
        onClose={() => {
          setMoveIds(null);
          requestAnimationFrame(() => moveOpener.current?.isConnected && moveOpener.current.focus());
        }}
      />

      <FolderPickerDialog
        open={movingFolder !== null}
        title={tf('moveFolderTitle', { name: movingFolder?.name ?? '' })}
        testIdPrefix="folder-move"
        sections={[
          {
            key: 'folders',
            folders: folderTargets,
            current: movingFolder?.parentId ? [movingFolder.parentId] : undefined,
            none: { label: tf('topLevel'), testId: 'folder-move-top' },
            testId: 'folder-move-folders',
          },
        ]}
        labels={{
          filter: tf('moveFilter'),
          empty: tf('moveFolderEmpty'),
          noMatch: tf('moveNoMatch'),
          current: tf('moveCurrent'),
          newFolder: tf('newFolder'),
          folderName: tf('folderName'),
          create: tf('moveCreate'),
          close: tf('close'),
        }}
        onPick={(_section, parentId) => {
          if (movingFolder && parentId !== movingFolder.parentId) void moveFolder(movingFolder.id, parentId);
          else {
            setMoveFolderId(null);
            requestAnimationFrame(() => moveOpener.current?.isConnected && moveOpener.current.focus());
          }
        }}
        onCreate={async (name) => {
          if (!movingFolder) return;
          const res = await createFolder(name);
          if ('error' in res) return res.error;
          await moveFolder(movingFolder.id, res.id, res.name);
        }}
        onClose={() => {
          setMoveFolderId(null);
          requestAnimationFrame(() => moveOpener.current?.isConnected && moveOpener.current.focus());
        }}
      />

      <ConfirmDialog
        open={confirmFolderDelete}
        title={tf('deleteFolderTitle', { name: activeFolder?.name ?? '' })}
        body={activeParent ? tf('deleteFolderBodyIn', { parent: activeParent.name }) : subfolders.length ? tf('deleteFolderBodyTree') : tf('deleteFolderBody')}
        confirmLabel={tf('deleteFolder')}
        cancelLabel={t('common.cancel')}
        danger
        busy={folderBusy}
        onConfirm={() => void deleteActiveFolder()}
        onCancel={() => setConfirmFolderDelete(false)}
      />
    </>
  );

  function siblingsOf(parentId: string | null) {
    return childFolders(folders, parentId);
  }
}
