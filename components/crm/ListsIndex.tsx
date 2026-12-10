'use client';

import { useMemo, useRef, useState, type FormEvent } from 'react';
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
import { ALL_FOLDERS, UNFILED, folderCounts, resolveFolderKey, rowsInFolder, type FolderKey } from './listFolders';
import CrmIcon from './CrmIcon';

export interface ListRow {
  id: string;
  name: string;
  entity: string;
  kind: 'static' | 'dynamic';
  memberCount: number;
  created: string;
  /** Carpeta de la lista; null = sin carpeta. */
  folderId: string | null;
}

export interface ListFolderOption {
  id: string;
  name: string;
}

interface ListsIndexProps {
  /** Título de la página: el header (título + CTA) lo arma la vista. */
  title: string;
  rows: ListRow[];
  /** Carpetas del workspace, por nombre. */
  folders: ListFolderOption[];
  /** Campos del filtro de las listas dinámicas (listRuleFields). */
  fields: RuleField[];
}

/**
 * Index de listas, como la página de Listas de HubSpot: carpetas a la
 * izquierda (Todas, Sin carpeta y las del workspace, con cuántas listas ve la
 * persona en cada una), la tabla de la carpeta elegida (?folder= en la URL) y
 * Mover a carpeta para una lista o varias seleccionadas. La carpeta abierta se
 * renombra o se borra desde su barra; al borrarla, sus listas quedan sin
 * carpeta. Una lista nueva se crea en la carpeta abierta.
 */
export default function ListsIndex({ rows: rowsProp, folders: foldersProp, fields, title }: ListsIndexProps) {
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
  const folderName = useMemo(() => new Map(folders.map((f) => [f.id, f.name])), [folders]);

  const [showForm, setShowForm] = useState(false);
  const [confirmingId, setConfirmingId] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [notice, setNotice] = useState<string | null>(null);
  // Carpeta nueva (en la columna de carpetas).
  const [creating, setCreating] = useState(false);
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
  const moveOpener = useRef<HTMLElement | null>(null);
  const newFolderBtn = useRef<HTMLButtonElement>(null);
  const renameBtn = useRef<HTMLButtonElement>(null);

  useKeyShortcut('c', () => setShowForm(true), !showForm);

  const errorText = (code: string | undefined) => {
    const key = `errors.${code ?? 'generic'}`;
    return t.has(key) ? t(key) : t('errors.generic');
  };

  function openFolder(key: FolderKey) {
    const url = new URL(window.location.href);
    if (key === ALL_FOLDERS) url.searchParams.delete('folder');
    else url.searchParams.set('folder', key);
    // pushState: useSearchParams lo sigue y Atrás vuelve a la carpeta anterior, sin pedirle nada al server.
    window.history.pushState(null, '', url.toString());
    setSelected(new Set());
    setRenaming(false);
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

  async function createFolder(name: string): Promise<{ id: string; name: string } | { error: string }> {
    const res = await fetch('/api/crm/list-folders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name }),
    }).catch(() => null);
    if (!res) return { error: errorText(undefined) };
    const body = (await res.json().catch(() => ({}))) as {
      id?: string;
      name?: string;
      error?: string;
    };
    if (res.status !== 201 || !body.id) return { error: errorText(body.error) };
    const folder = { id: body.id, name: body.name ?? name };
    setFolders((fs) => [...fs, folder].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })));
    return folder;
  }

  async function onCreateFolder(e: FormEvent) {
    e.preventDefault();
    const name = newName.trim();
    if (!name || createBusy) return;
    setCreateBusy(true);
    setCreateError(null);
    const res = await createFolder(name);
    setCreateBusy(false);
    if ('error' in res) {
      setCreateError(res.error);
      return;
    }
    setCreating(false);
    setNewName('');
    // El botón vuelve a montarse en el próximo render.
    requestAnimationFrame(() => newFolderBtn.current?.focus());
    router.refresh();
  }

  function cancelCreate() {
    setCreating(false);
    setNewName('');
    setCreateError(null);
    // El botón vuelve a montarse en el próximo render.
    requestAnimationFrame(() => newFolderBtn.current?.focus());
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
    setFolders((fs) => fs.map((f) => (f.id === activeFolder.id ? { ...f, name: saved } : f)).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' })));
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
    const gone = activeFolder.id;
    setFolders((fs) => fs.filter((f) => f.id !== gone));
    setRows((rs) => rs.map((r) => (r.folderId === gone ? { ...r, folderId: null } : r)));
    openFolder(ALL_FOLDERS);
    setNotice(tf('folderDeleted'));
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

  const pickerFolders: PickerFolder[] = folders.map((f, i) => ({
    id: f.id,
    name: f.name,
    parentId: null,
    position: i,
  }));
  const movingRows = moveIds ? rows.filter((r) => moveIds.includes(r.id)) : [];
  // "Está acá": la carpeta donde están todas las que se mueven (si es la misma).
  const sameFolder = movingRows.length && movingRows.every((r) => r.folderId === movingRows[0].folderId) ? movingRows[0].folderId : undefined;

  // La columna Carpeta solo en Todas las listas: dentro de una carpeta (o en Sin carpeta) sería la misma en todas las filas.
  const showFolderCol = active === ALL_FOLDERS;
  const allShownSelected = shown.length > 0 && shown.every((r) => selected.has(r.id));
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

  const navItem = (key: FolderKey, label: string, count: number, icon = false) => {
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
          {icon && <CrmIcon name="folder" />}
          <span className="crm-lf-name">{label}</span>
          <span className="crm-lf-count" data-testid="list-folder-count">
            {count}
          </span>
        </button>
      </li>
    );
  };

  let emptyInFolder: { title: string; body: string } | null = null;
  if (rows.length > 0 && shown.length === 0) {
    emptyInFolder = active === UNFILED ? { title: tf('unfiledEmptyTitle'), body: tf('unfiledEmptyBody') } : { title: tf('folderEmptyTitle'), body: tf('folderEmptyBody') };
  }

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
          <ListForm fields={fields} folderId={activeFolder?.id ?? null} onCancel={() => setShowForm(false)} />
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
              <h2 className="crm-lf-head">{tf('folders')}</h2>
              <ul className="crm-lf-list" role="list" data-testid="list-folders">
                {folders.map((f) => navItem(f.id, f.name, counts.get(f.id) ?? 0, true))}
              </ul>
            </>
          )}
          {creating ? (
            <form className="crm-lf-create" onSubmit={onCreateFolder}>
              <label className="sr-only" htmlFor="crm-lf-new-name">
                {tf('folderName')}
              </label>
              <input
                id="crm-lf-new-name"
                className="input"
                value={newName}
                placeholder={tf('folderName')}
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
                <button
                  type="submit"
                  className="btn btn-primary btn-sm"
                  disabled={!newName.trim() || createBusy}
                  aria-busy={createBusy || undefined}
                  data-testid="list-folder-new-save"
                >
                  {tf('createFolder')}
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
          ) : (
            <button
              ref={newFolderBtn}
              type="button"
              className="btn btn-ghost btn-sm crm-lf-new"
              onClick={() => {
                setCreating(true);
                setCreateError(null);
              }}
              data-testid="list-folder-new"
            >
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
                  <h2 className="crm-lf-title" data-testid="list-folder-title">
                    {activeFolder ? <CrmIcon name="folder" size={16} /> : null}
                    <span>{activeFolder ? activeFolder.name : tf('unfiled')}</span>
                  </h2>
                  {activeFolder && (
                    <div className="crm-lf-bar-actions">
                      <button
                        ref={renameBtn}
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() => {
                          setRenameValue(activeFolder.name);
                          setRenameError(null);
                          setRenaming(true);
                        }}
                        data-testid="list-folder-rename"
                      >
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

          {notice && (
            <p className="crm-lf-notice" role="status" data-testid="list-folder-notice">
              {notice}
            </p>
          )}

          {rows.length === 0 ? (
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
            <div className="table-wrap table-stack crm-lists-table">
              <table className="table crm-table">
                <thead>
                  <tr>
                    <th className="cell-check">
                      <input type="checkbox" className="row-check" checked={allShownSelected} onChange={toggleAll} aria-label={tf('selectAll')} data-testid="list-select-all" />
                    </th>
                    <th>{t('lists.nameLabel')}</th>
                    <th>{t('lists.kind')}</th>
                    {showFolderCol && <th>{tf('folder')}</th>}
                    <th className="num">{t('lists.membersTitle')}</th>
                    <th className="num cell-date">{t('lists.created')}</th>
                    <th aria-label={t('common.actions')} />
                  </tr>
                </thead>
                <tbody>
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
                          <input
                            type="checkbox"
                            className="row-check"
                            checked={selected.has(row.id)}
                            onChange={() => toggleOne(row.id)}
                            aria-label={row.name}
                            data-testid="list-row-check"
                          />
                        </td>
                        <td>
                          <Link href={`/app/crm/lists/${row.id}`} className="cell-name">
                            {row.name}
                          </Link>
                        </td>
                        <td data-label={t('lists.kind')}>
                          <span className={`badge kind-${row.kind}`}>{t(`lists.${row.kind}`)}</span>
                        </td>
                        {showFolderCol && (
                          <td data-label={tf('folder')} data-testid="list-row-folder" data-folder={row.folderId ?? ''}>
                            {fname && row.folderId ? (
                              <button type="button" className="crm-lf-cell" onClick={() => openFolder(row.folderId as string)} aria-label={tf('openFolder', { name: fname })}>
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

      <ConfirmDialog
        open={confirmFolderDelete}
        title={tf('deleteFolderTitle', { name: activeFolder?.name ?? '' })}
        body={tf('deleteFolderBody')}
        confirmLabel={tf('deleteFolder')}
        cancelLabel={t('common.cancel')}
        danger
        busy={folderBusy}
        onConfirm={() => void deleteActiveFolder()}
        onCancel={() => setConfirmFolderDelete(false)}
      />
    </>
  );
}
