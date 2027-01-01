'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Link, useRouter } from '@/i18n/navigation';
import CrmIcon from './CrmIcon';
import EmptyState from '@/components/ui/EmptyState';
import type { ListEntity } from '@/lib/crm-list-shared';

/** Una celda de la tabla de miembros: texto, o un badge (`badge` = clase de color, p. ej. stage-lead). */
export interface MemberCell {
  text: string;
  className?: string;
  badge?: string;
}

export interface MemberColumn {
  label: string;
  className?: string;
}

/** Un miembro de la lista: contacto, empresa, deal, ticket o lead, con su link y sus celdas en el orden de las columnas. */
export interface MemberRow {
  id: string;
  name: string;
  href: string;
  cells: MemberCell[];
}

interface SearchResult {
  id: string;
  name: string;
  detail: string;
}

interface ListMembersProps {
  listId: string;
  entity: ListEntity;
  /** En una lista de un objeto propio, el objeto (la búsqueda para agregar mira sus registros). */
  objectId?: string | null;
  columns: MemberColumn[];
  members: MemberRow[];
  /** Lista estática: se agregan y sacan miembros a mano. Una dinámica solo muestra la tabla. */
  editable: boolean;
  emptyTitle: string;
  emptyBody: string;
}

/** Busca registros del objeto de la lista para agregarlos (contactos, tickets y leads por su índice; empresas y deals por la búsqueda del CRM). */
async function searchRecords(entity: ListEntity, q: string, objectId: string | null): Promise<SearchResult[]> {
  if (entity === 'records') {
    if (!objectId) return [];
    const res = await fetch(`/api/crm/objects/${encodeURIComponent(objectId)}/records?q=${encodeURIComponent(q)}&pageSize=6`);
    if (!res.ok) return [];
    const data = (await res.json()) as { rows: Array<{ id: string; name: string }> };
    return data.rows.map((r) => ({ id: r.id, name: r.name, detail: '' }));
  }
  if (entity === 'tickets' || entity === 'leads') {
    const res = await fetch(`/api/crm/${entity}?q=${encodeURIComponent(q)}&pageSize=6`);
    if (!res.ok) return [];
    const data = (await res.json()) as { rows: Array<{ id: string; name: string; stage_name: string | null }> };
    return data.rows.map((r) => ({ id: r.id, name: r.name, detail: r.stage_name ?? '' }));
  }
  if (entity === 'contacts') {
    const res = await fetch(`/api/crm/contacts?q=${encodeURIComponent(q)}&pageSize=6`);
    if (!res.ok) return [];
    const data = (await res.json()) as { rows: Array<{ id: string; first_name: string; last_name: string; email: string }> };
    return data.rows.map((c) => ({ id: c.id, name: [c.first_name, c.last_name].filter(Boolean).join(' ') || c.email, detail: c.email }));
  }
  const res = await fetch(`/api/crm/search?q=${encodeURIComponent(q)}`);
  if (!res.ok) return [];
  const data = (await res.json()) as {
    companies?: Array<{ id: string; name: string; domain: string | null }>;
    deals?: Array<{ id: string; name: string }>;
  };
  if (entity === 'companies') return (data.companies ?? []).map((c) => ({ id: c.id, name: c.name, detail: c.domain ?? '' }));
  return (data.deals ?? []).map((d) => ({ id: d.id, name: d.name, detail: '' }));
}

/**
 * Miembros de una lista: la tabla del objeto de la lista (contactos, empresas,
 * deals, tickets, leads o registros de un objeto propio) y, en una estática,
 * buscar para agregar y quitar.
 */
export default function ListMembers({ listId, entity, objectId = null, columns, members, editable, emptyTitle, emptyBody }: ListMembersProps) {
  const t = useTranslations('crm');
  const router = useRouter();
  const [busyId, setBusyId] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Búsqueda con debounce de registros para agregar.
  useEffect(() => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    const q = search.trim();
    if (!q) {
      setResults([]);
      setSearching(false);
      return;
    }
    setSearching(true);
    debounceRef.current = setTimeout(() => {
      searchRecords(entity, q, objectId)
        .then((rows) => {
          setResults(rows);
          setSearching(false);
        })
        .catch(() => setSearching(false));
    }, 300);
    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
    };
  }, [search, entity, objectId]);

  async function addMember(recordId: string) {
    setBusyId(recordId);
    await fetch(`/api/crm/lists/${listId}/members`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recordIds: [recordId] }),
    }).catch(() => null);
    setBusyId(null);
    setSearch('');
    setResults([]);
    router.refresh();
  }

  async function removeMember(recordId: string) {
    setBusyId(recordId);
    await fetch(`/api/crm/lists/${listId}/members`, {
      method: 'DELETE',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ recordId }),
    }).catch(() => null);
    setBusyId(null);
    router.refresh();
  }

  const memberIds = new Set(members.map((m) => m.id));
  const addLabel = {
    contacts: t('lists.addMembers'),
    companies: t('lists.addCompanies'),
    deals: t('lists.addDeals'),
    tickets: t('lists.addTickets'),
    leads: t('lists.addLeads'),
    records: t('lists.addRecords'),
  }[entity];
  const fresh = results.filter((r) => !memberIds.has(r.id));

  return (
    <div className="list-members" data-testid="list-members" data-entity={entity}>
      {editable && (
        <div className="member-add">
          <input
            className="input"
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder={addLabel}
            aria-label={addLabel}
            data-testid="list-member-search"
          />
          {(searching || results.length > 0) && (
            <div className="member-results">
              {fresh.map((r) => (
                <div className="member-result" key={r.id} data-testid="list-member-result">
                  <span>
                    {r.name} {r.detail && <span className="muted">{r.detail}</span>}
                  </span>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    disabled={busyId === r.id}
                    aria-busy={busyId === r.id || undefined}
                    onClick={() => addMember(r.id)}
                    data-testid="list-member-add"
                  >
                    {t('common.add')}
                  </button>
                </div>
              ))}
              {!searching && fresh.length === 0 && <p className="muted member-result-empty">{t('record.noResults')}</p>}
            </div>
          )}
        </div>
      )}

      {members.length === 0 ? (
        <EmptyState quiet={editable} title={emptyTitle} body={emptyBody} />
      ) : (
        <div className="table-wrap">
          <table className="table crm-table">
            <caption className="sr-only">{t('lists.membersTitle')}</caption>
            <thead>
              <tr>
                {columns.map((c, i) => (
                  <th key={i} className={c.className} scope="col">
                    {c.label}
                  </th>
                ))}
                {editable && (
                  <th scope="col">
                    <span className="sr-only">{t('common.actions')}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {members.map((m) => (
                <tr key={m.id} className={busyId === m.id ? 'row-busy' : undefined} data-testid="list-member-row" data-record-id={m.id}>
                  <td>
                    <Link href={m.href} className="cell-name">
                      {m.name}
                    </Link>
                  </td>
                  {m.cells.map((c, i) => (
                    <td key={i} className={c.className}>
                      {c.badge ? <span className={`badge ${c.badge}`}>{c.text}</span> : c.text || '—'}
                    </td>
                  ))}
                  {editable && (
                    <td>
                      <div className="cell-actions">
                        <button
                          type="button"
                          className="btn btn-ghost btn-icon btn-sm row-delete"
                          title={t('lists.removeMember')}
                          aria-label={`${t('lists.removeMember')}: ${m.name}`}
                          onClick={() => removeMember(m.id)}
                          data-testid="list-member-remove"
                        >
                          <CrmIcon name="x" />
                        </button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
