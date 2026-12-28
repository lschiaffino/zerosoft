'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import CrmIcon from './CrmIcon';

/**
 * Carpetas del catálogo de productos (como las de la biblioteca de productos
 * de HubSpot): la columna con Todos, Sin carpeta y cada carpeta con su
 * conteo, y la barra de la carpeta abierta con renombrar y borrar. Abrir una
 * carpeta es un link (`?folder=`), así la página la filtra en el server y se
 * puede compartir. Crear, renombrar y borrar: dueño y admins.
 */

export interface ProductFolderItem {
  id: string;
  name: string;
  count: number;
}

/** `all`, `none` (sin carpeta) o el id de una carpeta. */
export type ProductFolderKey = string;

interface QueryState {
  q: string;
  showArchived: boolean;
}

function folderHref(key: ProductFolderKey, s: QueryState) {
  return {
    pathname: '/app/crm/products' as const,
    query: {
      ...(key !== 'all' ? { folder: key } : {}),
      ...(s.q ? { q: s.q } : {}),
      ...(s.showArchived ? { archived: '1' } : {}),
    },
  };
}

function useErrorText() {
  const t = useTranslations('crm');
  return (code: string | undefined) => {
    if (code === 'folder_exists') return t('products.folders.exists');
    if (code === 'too_many_folders') return t('products.folders.tooMany');
    const key = `errors.${code ?? 'generic'}`;
    return t.has(key) ? t(key) : t('errors.generic');
  };
}

interface NavProps extends QueryState {
  folders: ProductFolderItem[];
  active: ProductFolderKey;
  allCount: number;
  unfiledCount: number;
  canEdit: boolean;
}

/** Columna de carpetas: a la izquierda en la compu, arriba en renglones en el teléfono. */
export function ProductFolderNav({ folders, active, allCount, unfiledCount, canEdit, q, showArchived }: NavProps) {
  const t = useTranslations('crm');
  const tf = useTranslations('crm.products.folders');
  const router = useRouter();
  const errorText = useErrorText();
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const newBtn = useRef<HTMLButtonElement>(null);
  const state = { q, showArchived };

  function cancel() {
    setCreating(false);
    setName('');
    setError(null);
    requestAnimationFrame(() => newBtn.current?.focus());
  }

  async function onCreate(e: FormEvent) {
    e.preventDefault();
    const clean = name.trim();
    if (!clean || busy) return;
    setBusy(true);
    setError(null);
    const res = await fetch('/api/crm/product-folders', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ name: clean }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { id?: string; error?: string } | undefined;
    setBusy(false);
    if (!res || res.status !== 201 || !body?.id) {
      setError(errorText(body?.error));
      return;
    }
    setCreating(false);
    setName('');
    // Se abre la carpeta nueva, como en HubSpot.
    router.push(folderHref(body.id, state));
  }

  const item = (key: ProductFolderKey, label: string, count: number, icon: boolean) => {
    const on = active === key;
    return (
      <li key={key}>
        <Link
          href={folderHref(key, state)}
          className={`crm-lf-item${on ? ' is-active' : ''}`}
          aria-current={on ? 'page' : undefined}
          title={label}
          data-testid="product-folder-link"
          data-folder={key}
        >
          {icon && <CrmIcon name="folder" />}
          <span className="crm-lf-name">{label}</span>
          <span className="crm-lf-count" data-testid="product-folder-count">
            {count}
          </span>
        </Link>
      </li>
    );
  };

  return (
    <nav className="crm-lf-nav" aria-label={tf('title')} data-testid="product-folders-nav">
      <ul className="crm-lf-list" role="list">
        {item('all', tf('all'), allCount, false)}
        {item('none', tf('unfiled'), unfiledCount, false)}
      </ul>
      {folders.length > 0 && (
        <>
          <h2 className="crm-lf-head">{tf('title')}</h2>
          <ul className="crm-lf-list" role="list" data-testid="product-folders">
            {folders.map((f) => item(f.id, f.name, f.count, true))}
          </ul>
        </>
      )}
      {canEdit &&
        (creating ? (
          <form className="crm-lf-create" onSubmit={onCreate} data-testid="product-folder-create">
            <label className="sr-only" htmlFor="prod-folder-new-name">
              {tf('name')}
            </label>
            <input
              id="prod-folder-new-name"
              className="input"
              value={name}
              placeholder={tf('name')}
              maxLength={80}
              autoFocus
              autoComplete="off"
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape') {
                  e.preventDefault();
                  cancel();
                }
              }}
              data-testid="product-folder-new-name"
            />
            <div className="crm-lf-create-actions">
              <button
                type="submit"
                className="btn btn-primary btn-sm"
                disabled={!name.trim() || busy}
                aria-busy={busy || undefined}
                data-testid="product-folder-new-save"
              >
                {tf('create')}
              </button>
              <button type="button" className="btn btn-ghost btn-sm" onClick={cancel}>
                {t('common.cancel')}
              </button>
            </div>
            {error && (
              <p className="ui-error" role="alert">
                {error}
              </p>
            )}
          </form>
        ) : (
          <button
            ref={newBtn}
            type="button"
            className="btn btn-ghost btn-sm crm-lf-new"
            onClick={() => setCreating(true)}
            data-testid="product-folder-new"
          >
            <CrmIcon name="plus" />
            {tf('new')}
          </button>
        ))}
    </nav>
  );
}

interface BarProps extends QueryState {
  /** La carpeta abierta; null = Sin carpeta. */
  folder: { id: string; name: string } | null;
  canEdit: boolean;
}

/** Título de la carpeta abierta (o de Sin carpeta), con renombrar y borrar. */
export function ProductFolderBar({ folder, canEdit, q, showArchived }: BarProps) {
  const t = useTranslations('crm');
  const tf = useTranslations('crm.products.folders');
  const router = useRouter();
  const errorText = useErrorText();
  const [renaming, setRenaming] = useState(false);
  const [value, setValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const renameBtn = useRef<HTMLButtonElement>(null);

  function startRename() {
    if (!folder) return;
    setValue(folder.name);
    setError(null);
    setRenaming(true);
  }

  function cancelRename() {
    setRenaming(false);
    setError(null);
    requestAnimationFrame(() => renameBtn.current?.focus());
  }

  async function onRename(e: FormEvent) {
    e.preventDefault();
    if (!folder || busy) return;
    const name = value.trim();
    if (!name) {
      setError(t('errors.missing_name'));
      return;
    }
    setBusy(true);
    setError(null);
    const res = await fetch('/api/crm/product-folders', {
      method: 'PATCH',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id: folder.id, name }),
    }).catch(() => null);
    const body = (await res?.json().catch(() => ({}))) as { error?: string } | undefined;
    setBusy(false);
    if (!res?.ok) {
      setError(errorText(body?.error));
      return;
    }
    setRenaming(false);
    router.refresh();
    requestAnimationFrame(() => renameBtn.current?.focus());
  }

  async function onDelete() {
    if (!folder) return;
    setBusy(true);
    const res = await fetch(`/api/crm/product-folders?id=${encodeURIComponent(folder.id)}`, { method: 'DELETE' }).catch(() => null);
    setBusy(false);
    setConfirmDelete(false);
    if (!res || (!res.ok && res.status !== 404)) {
      setError(errorText(undefined));
      return;
    }
    // Sus productos quedan sin carpeta: se vuelve a Todos.
    router.push(folderHref('all', { q, showArchived }));
    router.refresh();
  }

  return (
    <div className="crm-lf-bar" data-testid="product-folder-bar">
      {folder && renaming ? (
        <form className="crm-lf-rename" onSubmit={onRename}>
          <label className="sr-only" htmlFor="prod-folder-rename">
            {tf('name')}
          </label>
          <input
            id="prod-folder-rename"
            className="input"
            value={value}
            maxLength={80}
            autoFocus
            autoComplete="off"
            onChange={(e) => setValue(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                e.preventDefault();
                cancelRename();
              }
            }}
            data-testid="product-folder-rename-input"
          />
          <button
            type="submit"
            className="btn btn-primary btn-sm"
            disabled={busy}
            aria-busy={busy || undefined}
            data-testid="product-folder-rename-save"
          >
            {t('common.save')}
          </button>
          <button type="button" className="btn btn-ghost btn-sm" onClick={cancelRename}>
            {t('common.cancel')}
          </button>
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
        </form>
      ) : (
        <>
          <h2 className="crm-lf-title" data-testid="product-folder-title">
            {folder ? <CrmIcon name="folder" size={16} /> : null}
            <span>{folder ? folder.name : tf('unfiled')}</span>
          </h2>
          {folder && canEdit && (
            <div className="crm-lf-bar-actions">
              <button
                ref={renameBtn}
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={startRename}
                data-testid="product-folder-rename"
              >
                <CrmIcon name="edit" />
                {tf('rename')}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm crm-lf-delete"
                onClick={() => setConfirmDelete(true)}
                data-testid="product-folder-delete"
              >
                <CrmIcon name="x" />
                {tf('delete')}
              </button>
            </div>
          )}
          {error && (
            <p className="ui-error" role="alert">
              {error}
            </p>
          )}
        </>
      )}
      <ConfirmDialog
        open={confirmDelete}
        title={tf('deleteTitle', { name: folder?.name ?? '' })}
        body={tf('deleteBody')}
        confirmLabel={tf('delete')}
        cancelLabel={t('common.cancel')}
        danger
        busy={busy}
        onConfirm={() => void onDelete()}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
