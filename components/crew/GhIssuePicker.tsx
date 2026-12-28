'use client';

import { useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { GhIssueOption } from '@/lib/crew/types';
import { api, useErrorText } from './ui';

const SEARCH_MS = 300;

export interface GhIssuePick {
  number: number;
  url: string;
  title: string;
  prompt: string;
}

/**
 * Elegir un issue de GitHub del repo para arrancar la tarea desde él: los abiertos más recientes, con búsqueda por
 * texto o número. Lee de GitHub con el token de la persona solo al abrir la lista y al buscar (nada en la base). Esc
 * cierra la lista sin cerrar el diálogo.
 */
export default function GhIssuePicker({ repo, onPick, onClose }: { repo: string; onPick: (issue: GhIssuePick) => void; onClose: () => void }) {
  const t = useTranslations('crew.form');
  const errorText = useErrorText();
  const [query, setQuery] = useState('');
  const [issues, setIssues] = useState<GhIssueOption[] | null>(null);
  const [error, setError] = useState('');
  const [picking, setPicking] = useState<number | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    const my = ++seq.current;
    const run = async () => {
      const qs = new URLSearchParams({ repo });
      if (query.trim()) qs.set('q', query.trim());
      const r = await api<{ issues: GhIssueOption[] }>(`/api/crew/issues?${qs}`);
      if (my !== seq.current) return;
      if (!r.ok) {
        setIssues([]);
        setError(errorText(r.data.error));
        return;
      }
      setError('');
      setIssues(r.data.issues);
    };
    // La primera carga sale enseguida; al tipear, espera a que la persona pare.
    const id = window.setTimeout(() => void run(), query ? SEARCH_MS : 0);
    return () => window.clearTimeout(id);
  }, [repo, query, errorText]);

  const pick = async (n: number) => {
    if (picking !== null) return;
    setPicking(n);
    setError('');
    const r = await api<{ issue: GhIssuePick }>(`/api/crew/issues?${new URLSearchParams({ repo, number: String(n) })}`);
    setPicking(null);
    if (!r.ok) {
      setError(errorText(r.data.error));
      return;
    }
    onPick(r.data.issue);
  };

  return (
    <div
      className="cw-gh-issues"
      data-testid="crew-gh-issues"
      onKeyDown={(e) => {
        // Esc cierra la lista; el diálogo sigue abierto (preventDefault frena el cancel del <dialog>).
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div className="cw-gh-issues-head">
        <input
          className="input"
          type="search"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={t('ghIssueSearch')}
          aria-label={t('ghIssueSearch')}
          maxLength={100}
          autoFocus
          data-testid="crew-gh-issue-search"
        />
        <button type="button" className="btn btn-ghost cw-icon-btn" onClick={onClose} aria-label={t('ghIssueClose')} data-testid="crew-gh-issue-close">
          <span aria-hidden="true">×</span>
        </button>
      </div>
      {error && (
        <p className="ui-error" role="alert" data-testid="crew-gh-issue-error">
          {error}
        </p>
      )}
      {issues === null ? (
        <p className="ui-help" role="status">
          {t('ghIssueLoading')}
        </p>
      ) : issues.length === 0 ? (
        !error && (
          <p className="ui-help" role="status" data-testid="crew-gh-issue-empty">
            {t('ghIssueEmpty')}
          </p>
        )
      ) : (
        <ul className="cw-gh-issue-list" aria-label={t('ghIssueList', { repo })} aria-busy={picking !== null}>
          {issues.map((i) => (
            <li key={i.number}>
              <button type="button" className="cw-gh-issue" onClick={() => void pick(i.number)} disabled={picking !== null} data-testid="crew-gh-issue" data-number={i.number}>
                <span className="cw-gh-issue-title">
                  <span className="cw-mono cw-gh-issue-num">#{i.number}</span> {i.title}
                </span>
                {(i.labels.length > 0 || i.comments > 0 || i.author) && (
                  <span className="cw-row-meta">
                    {[i.author, ...i.labels, i.comments > 0 ? t('ghIssueComments', { n: i.comments }) : ''].filter(Boolean).join(' · ')}
                  </span>
                )}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
