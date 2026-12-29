'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslations } from 'next-intl';
import { Modal } from '../dialog-kit';
import Avatar from './Avatar';
import { ArrowLeft, Ban, Search, UserPlus } from './icons';
import { formatPhone } from '@/components/inbox/wa/util';
import '@/styles/wa-blocked.css';

export interface BlockedContact {
  id: string;
  name: string;
  /** Sin "+"; puede venir oculto ("54 ••• 00"). */
  phone: string;
  blockedAt: string | null;
}

/** El teléfono como lo muestra WhatsApp; si viene oculto, tal cual con su "+". */
function phoneText(phone: string): string {
  if (!phone) return '';
  return /^\d+$/.test(phone) ? formatPhone(phone) : `+${phone}`;
}

/**
 * Los contactos bloqueados de una línea (Lines) o de un número (Inbox), como Ajustes › Privacidad › Contactos
 * bloqueados de WhatsApp Web: la lista con "Desbloquear" en cada uno y "Agregar contacto bloqueado", que busca entre
 * los chats 1:1 que no están bloqueados. `api`: la ruta de la app con el número en la query (GET lista,
 * GET `&candidates=1&q=` busca, POST `{ chatId, block }` bloquea o desbloquea). Esc en la búsqueda vuelve a la lista.
 */
export default function WaBlockedDialog({ open, api, onClose }: { open: boolean; api: string; onClose: () => void }) {
  const t = useTranslations('inboxWa.blockedList');
  const [list, setList] = useState<BlockedContact[] | null>(null);
  const [canBlock, setCanBlock] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [adding, setAdding] = useState(false);
  const [q, setQ] = useState('');
  const [candidates, setCandidates] = useState<BlockedContact[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [status, setStatus] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const addBtn = useRef<HTMLButtonElement>(null);
  const sep = api.includes('?') ? '&' : '?';

  const errText = useCallback((code: string | undefined) => (code && t.has(`errors.${code}`) ? t(`errors.${code}`) : t('errors.generic')), [t]);

  const load = useCallback(async () => {
    setLoadError('');
    try {
      const r = await fetch(api, { credentials: 'same-origin' });
      const data = (await r.json().catch(() => ({}))) as { blocked?: BlockedContact[]; canBlock?: boolean; error?: string };
      if (!r.ok) throw new Error(data.error || 'generic');
      setList(data.blocked ?? []);
      setCanBlock(data.canBlock !== false);
    } catch (err) {
      setLoadError((err as Error).message || 'generic');
    }
  }, [api]);

  useEffect(() => {
    if (!open) return;
    setList(null);
    setAdding(false);
    setQ('');
    setCandidates(null);
    setError('');
    setStatus('');
    void load();
  }, [open, load]);

  // Buscar candidatos mientras se escribe (con una pausa corta, y solo la última respuesta cuenta).
  useEffect(() => {
    if (!open || !adding) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const r = await fetch(`${api}${sep}candidates=1&q=${encodeURIComponent(q.trim())}`, { credentials: 'same-origin', signal: ctrl.signal });
        const data = (await r.json().catch(() => ({}))) as { candidates?: BlockedContact[]; error?: string };
        if (!r.ok) throw new Error(data.error || 'generic');
        setCandidates(data.candidates ?? []);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setError(errText((err as Error).message));
      }
    }, 200);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
  }, [open, adding, q, api, sep, errText]);

  useEffect(() => {
    if (adding) search.current?.focus();
  }, [adding]);

  function backToList() {
    setAdding(false);
    setQ('');
    setCandidates(null);
    requestAnimationFrame(() => addBtn.current?.focus());
  }

  async function setBlocked(c: BlockedContact, block: boolean) {
    setBusy(c.id);
    setError('');
    setStatus('');
    try {
      const r = await fetch(api, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ chatId: c.id, block }) });
      const data = (await r.json().catch(() => ({}))) as { error?: string };
      if (!r.ok) {
        setError(errText(data.error));
        return;
      }
      if (block) {
        setList((prev) => [{ ...c, blockedAt: new Date().toISOString() }, ...(prev ?? []).filter((x) => x.id !== c.id)]);
        setStatus(t('blockedStatus', { name: c.name }));
        backToList();
      } else {
        setList((prev) => (prev ?? []).filter((x) => x.id !== c.id));
        setStatus(t('unblockedStatus', { name: c.name }));
        // El foco no se pierde con la fila: va a "Agregar".
        requestAnimationFrame(() => addBtn.current?.focus());
      }
    } catch {
      setError(errText('generic'));
    } finally {
      setBusy(null);
    }
  }

  function row(c: BlockedContact, action: 'block' | 'unblock') {
    const phone = phoneText(c.phone);
    // Sin nombre (solo el número, o un chat por lid): el número hace de nombre, o "Contacto de WhatsApp".
    const onlyPhone = !c.name || (/^\+?[\d\s()-]+$/.test(c.name) && c.name.replace(/\D/g, '') === c.phone);
    const name = onlyPhone ? phone || c.name || t('unknown') : c.name;
    const showPhone = !!phone && !onlyPhone;
    return (
      <li key={c.id} className="wa-blocked-row" data-testid={action === 'unblock' ? 'wa-blocked-item' : 'wa-blocked-candidate'} data-chat-id={c.id}>
        <Avatar name={name} kind="dm" size={40} seed={c.id} />
        <span className="wa-blocked-who">
          <span className="wa-blocked-name" data-testid="wa-blocked-name">
            {name}
          </span>
          {showPhone && (
            <span className="wa-blocked-phone" dir="ltr">
              {phone}
            </span>
          )}
        </span>
        {canBlock && (
          <button
            type="button"
            className={`btn btn-sm ${action === 'block' ? 'btn-danger' : 'btn-secondary'}`}
            onClick={() => void setBlocked({ ...c, name }, action === 'block')}
            disabled={!!busy}
            aria-label={action === 'block' ? t('blockName', { name }) : t('unblockName', { name })}
            data-testid={action === 'block' ? 'wa-blocked-block' : 'wa-blocked-unblock'}
          >
            {action === 'block' ? t('block') : t('unblock')}
          </button>
        )}
      </li>
    );
  }

  return (
    <Modal
      open={open}
      title={t('title')}
      onClose={onClose}
      busy={!!busy}
      foot={
        <button type="button" className="btn btn-secondary btn-sm" onClick={onClose} disabled={!!busy} data-testid="wa-blocked-close">
          {t('close')}
        </button>
      }
    >
      <div className="wa-blocked" data-testid="wa-blocked" aria-busy={!list && !loadError ? true : undefined}>
        {!list && !loadError && (
          <p className="ui-help" role="status" data-testid="wa-blocked-loading">
            {t('loading')}
          </p>
        )}
        {loadError && (
          <div className="wa-blocked-failed" data-testid="wa-blocked-load-error">
            <p className="ui-error" role="alert">
              {loadError === 'generic' ? t('loadError') : errText(loadError)}
            </p>
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => void load()}>
              {t('retry')}
            </button>
          </div>
        )}
        {list && !adding && (
          <>
            {canBlock && (
              <button ref={addBtn} type="button" className="wa-blocked-add" onClick={() => setAdding(true)} disabled={!!busy} data-testid="wa-blocked-add">
                <span className="wa-blocked-add-icon" aria-hidden="true">
                  <UserPlus size={20} />
                </span>
                <span>{t('add')}</span>
              </button>
            )}
            {list.length ? (
              <ul className="wa-blocked-list" aria-label={t('listLabel')} data-testid="wa-blocked-list">
                {list.map((c) => row(c, 'unblock'))}
              </ul>
            ) : (
              <div className="wa-blocked-empty" data-testid="wa-blocked-empty">
                <Ban size={28} />
                <p>{t('empty')}</p>
              </div>
            )}
            <p className="ui-help wa-blocked-help">{canBlock ? t('help') : t('unsupported')}</p>
          </>
        )}
        {list && adding && (
          <div className="wa-blocked-pick" data-testid="wa-blocked-pick">
            <div className="wa-blocked-search">
              <button type="button" className="wa-blocked-back" onClick={backToList} aria-label={t('back')} title={t('back')} data-testid="wa-blocked-back">
                <ArrowLeft size={20} />
              </button>
              <label className="wa-blocked-field">
                <Search size={16} />
                <input
                  ref={search}
                  className="wa-blocked-input"
                  type="search"
                  value={q}
                  placeholder={t('searchPlaceholder')}
                  aria-label={t('searchLabel')}
                  data-testid="wa-blocked-search"
                  onChange={(e) => setQ(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Escape') {
                      // Esc vuelve a la lista; el diálogo sigue abierto.
                      e.preventDefault();
                      e.stopPropagation();
                      backToList();
                    }
                  }}
                />
              </label>
            </div>
            {!candidates ? (
              <p className="ui-help" role="status">
                {t('loading')}
              </p>
            ) : candidates.length ? (
              <ul className="wa-blocked-list" aria-label={t('candidatesLabel')} data-testid="wa-blocked-candidates">
                {candidates.map((c) => row(c, 'block'))}
              </ul>
            ) : (
              <p className="ui-help wa-blocked-none" data-testid="wa-blocked-no-match">
                {q.trim() ? t('noMatch') : t('noChats')}
              </p>
            )}
          </div>
        )}
        {error && (
          <p className="ui-error" role="alert" data-testid="wa-blocked-error">
            {error}
          </p>
        )}
        <p className="sr-only" role="status" data-testid="wa-blocked-status">
          {status}
        </p>
      </div>
    </Modal>
  );
}
