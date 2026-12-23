'use client';

import { useCallback, useEffect, useId, useState, type KeyboardEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import TrackIcon from '@/components/track/TrackIcon';
import { TRACK_DOCUMENTS_CHANGED } from '@/components/track/trackEvents';
import type { DocumentEntityType, TrackDocument } from '@/lib/track-documents';
import { api, fmtInstantDay } from './shared';
import FavoriteStar from './FavoriteStar';

interface Hit {
  id: string;
  title: string;
}

function base(type: DocumentEntityType, id: string): string {
  const kind = type === 'plan' ? 'plans' : type === 'team' ? 'projects' : 'initiatives';
  return `/api/track/${kind}/${id}/documents`;
}

/**
 * Crea una página como documento del project o la iniciativa (lo usa `[[` en
 * su descripción) y avisa a la lista.
 */
export async function createEntityDoc(type: DocumentEntityType, id: string, title: string): Promise<{ id: string; title: string } | null> {
  const res = await api<TrackDocument>(base(type, id), 'POST', { title });
  if (!res.ok) return null;
  window.dispatchEvent(new Event(TRACK_DOCUMENTS_CHANGED));
  return { id: res.data.id, title: res.data.title };
}

/**
 * Documentos de un project, una iniciativa o un team, como en Linear: páginas de Docs
 * enlazadas. "Nuevo documento" crea una página y la abre en Docs; "Agregar
 * existente" busca entre las páginas de Docs; quitar solo la saca de la lista.
 * La estrella de cada documento lo suma a Favoritos en el sidebar.
 */
export default function EntityDocuments({ type, entityId }: { type: DocumentEntityType; entityId: string }) {
  const t = useTranslations('trackPlanning');
  const locale = useLocale();
  const router = useRouter();
  const headId = useId();
  const listId = useId();
  const [rows, setRows] = useState<TrackDocument[] | null>(null);
  const [loadError, setLoadError] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [adding, setAdding] = useState(false);
  const [query, setQuery] = useState('');
  const [hits, setHits] = useState<Hit[] | null>(null);
  const [active, setActive] = useState(0);
  // Documentos favoritos de la persona: se piden una vez para todas las estrellas de la lista.
  const [favDocs, setFavDocs] = useState<Set<string> | null>(null);
  useEffect(() => {
    let alive = true;
    void api<{ rows: Array<{ kind: string; id: string }> }>('/api/track/favorites').then((res) => {
      if (alive) setFavDocs(new Set(res.ok ? res.data.rows.filter((f) => f.kind === 'doc').map((f) => f.id) : []));
    });
    return () => {
      alive = false;
    };
  }, []);

  const load = useCallback(async () => {
    const res = await api<{ rows: TrackDocument[] }>(base(type, entityId));
    if (!res.ok) {
      setLoadError(true);
      return;
    }
    setLoadError(false);
    setRows(res.data.rows);
  }, [type, entityId]);
  useEffect(() => {
    void load();
    const onChanged = () => void load();
    window.addEventListener(TRACK_DOCUMENTS_CHANGED, onChanged);
    return () => window.removeEventListener(TRACK_DOCUMENTS_CHANGED, onChanged);
  }, [load]);

  // Búsqueda de páginas de Docs: sin texto, las editadas hace poco.
  useEffect(() => {
    if (!adding) return;
    let alive = true;
    const timer = window.setTimeout(() => {
      const url = query.trim() ? `/api/docs/search?q=${encodeURIComponent(query.trim())}` : '/api/docs/search?recent=1';
      void api<{ rows: Array<Hit & { row_id?: string }> }>(url).then((res) => {
        if (!alive) return;
        // Solo páginas (no filas de bases).
        setHits(res.ok ? res.data.rows.filter((r) => !r.row_id).map((r) => ({ id: r.id, title: r.title })) : []);
        setActive(0);
      });
    }, 150);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
  }, [adding, query]);

  const linked = new Set((rows ?? []).map((r) => r.id));
  const options = (hits ?? []).filter((h) => !linked.has(h.id)).slice(0, 8);

  const createNew = async () => {
    setBusy(true);
    const res = await api<TrackDocument>(base(type, entityId), 'POST', { title: '' });
    setBusy(false);
    if (!res.ok) {
      setError(t(res.status === 403 ? 'docs.createForbidden' : 'common.saveError'));
      return;
    }
    setError(null);
    router.push(`/app/docs/${res.data.id}`);
  };

  const addExisting = async (hit: Hit) => {
    const res = await api<TrackDocument>(base(type, entityId), 'POST', { pageId: hit.id });
    if (!res.ok) {
      setError(t('common.saveError'));
      return;
    }
    setError(null);
    setRows((prev) => [...(prev ?? []).filter((r) => r.id !== res.data.id), res.data]);
    setAdding(false);
    setQuery('');
    setHits(null);
  };

  const remove = async (doc: TrackDocument) => {
    const prev = rows;
    setRows((r) => (r ?? []).filter((x) => x.id !== doc.id));
    const res = await api(`${base(type, entityId)}/${doc.id}`, 'DELETE');
    if (!res.ok) {
      setRows(prev);
      setError(t('common.saveError'));
    } else setError(null);
  };

  const closeSearch = () => {
    setAdding(false);
    setQuery('');
    setHits(null);
  };

  const onSearchKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      closeSearch();
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((a) => (options.length ? (a + 1) % options.length : 0));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((a) => (options.length ? (a - 1 + options.length) % options.length : 0));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const hit = options[active];
      if (hit) void addExisting(hit);
    }
  };

  const name = (d: { title: string }) => d.title.trim() || t('docs.untitled');

  return (
    <section className="tp-card tp-docs" aria-labelledby={headId} data-testid="tp-docs">
      <div className="tp-card-head">
        <h3 id={headId} className="tp-card-title">
          {t('docs.title')}
        </h3>
        <div className="tp-docs-actions">
          {!adding && (
            <button type="button" className="btn btn-sm btn-ghost" onClick={() => setAdding(true)} data-testid="tp-doc-add">
              {t('docs.addExisting')}
            </button>
          )}
          <button type="button" className="btn btn-sm" onClick={() => void createNew()} disabled={busy} data-testid="tp-doc-new">
            <TrackIcon name="plus" size={12} /> {t('docs.new')}
          </button>
        </div>
      </div>
      {rows === null && !loadError && <span className="ui-skeleton ui-skeleton-text" />}
      {loadError && (
        <p className="ui-error" role="alert">
          {t('common.loadError')}{' '}
          <button type="button" className="tp-link-btn" onClick={() => void load()}>
            {t('common.retry')}
          </button>
        </p>
      )}
      {rows && rows.length === 0 && !adding && <p className="ui-help">{t(type === 'plan' ? 'docs.emptyPlan' : type === 'team' ? 'docs.emptyTeam' : 'docs.emptyInitiative')}</p>}
      {rows && rows.length > 0 && (
        <ul className="tp-links" role="list" data-testid="tp-doc-list">
          {rows.map((d) => (
            <li key={d.id} className="tp-link" data-testid="tp-doc-row" data-doc-id={d.id}>
              <TrackIcon name="doc" size={13} />
              <Link href={`/app/docs/${d.id}`} className="tp-link-a">
                <span className="tp-link-title">{name(d)}</span>
                <span className="tp-link-host">{t('docs.edited', { date: fmtInstantDay(d.updated_at, locale) })}</span>
              </Link>
              <FavoriteStar kind="doc" id={d.id} name={name(d)} initial={favDocs ? favDocs.has(d.id) : false} />
              <button
                type="button"
                className="btn btn-sm btn-ghost btn-icon"
                aria-label={t('docs.remove', { name: name(d) })}
                onClick={() => void remove(d)}
                data-testid="tp-doc-remove"
              >
                <TrackIcon name="close" size={12} />
              </button>
            </li>
          ))}
        </ul>
      )}
      {adding && (
        <div className="tp-doc-search">
          <input
            className="input"
            type="search"
            role="combobox"
            aria-expanded={options.length > 0}
            aria-controls={listId}
            aria-activedescendant={options[active] ? `${listId}-${options[active].id}` : undefined}
            aria-autocomplete="list"
            aria-label={t('docs.search')}
            placeholder={t('docs.search')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={onSearchKey}
            onBlur={(e) => {
              // Clic en una opción: no cierra antes de elegirla.
              if (!e.currentTarget.parentElement?.contains(e.relatedTarget as Node | null)) closeSearch();
            }}
            autoFocus
            data-testid="tp-doc-search"
          />
          <ul id={listId} role="listbox" aria-label={t('docs.search')} className="tp-doc-options">
            {options.map((h, i) => (
              <li
                key={h.id}
                id={`${listId}-${h.id}`}
                role="option"
                aria-selected={i === active}
                tabIndex={-1}
                className="tp-doc-option"
                data-testid="tp-doc-option"
                data-doc-id={h.id}
                onMouseDown={(e) => e.preventDefault()}
                onMouseEnter={() => setActive(i)}
                onClick={() => void addExisting(h)}
              >
                <TrackIcon name="doc" size={13} />
                <span className="tp-link-title">{name(h)}</span>
              </li>
            ))}
          </ul>
          {hits !== null && options.length === 0 && <p className="ui-help">{t('docs.noResults')}</p>}
        </div>
      )}
      {error && (
        <p className="ui-error" role="alert">
          {error}
        </p>
      )}
    </section>
  );
}
