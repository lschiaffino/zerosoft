'use client';

import { useEffect, useState } from 'react';
import { useTranslations } from 'next-intl';
import { markdownLink } from '@/lib/crm-note-format';

interface MeetingLink {
  slug: string;
  title: string;
  durationMin: number;
  /** Path público sin locale: /book/<handle>/<slug>. */
  path: string;
}

export interface InsertableLinks {
  meetings: MeetingLink[];
  documents: Array<{ id: string; name: string; filename: string }>;
}

/**
 * Los ítems del menú "Insertar link" del composer de email, como Meetings y Documents en el de HubSpot: los links
 * de agenda de quien escribe (sus tipos de reunión activos de Cal) y los documentos de la biblioteca del CRM. Un
 * link de agenda lleva a la página pública de reserva; un documento, a su link con seguimiento (el del contacto del
 * registro, si hay uno: así se sabe quién lo abrió). Las listas se piden recién al abrir el menú, una vez.
 */
export default function EmailInsertLinks({
  locale,
  contactId,
  cached,
  onLoaded,
  onInsert,
  onError,
  close,
}: {
  locale: string;
  contactId?: string;
  cached: InsertableLinks | null;
  onLoaded: (links: InsertableLinks) => void;
  onInsert: (markdown: string) => void;
  onError: () => void;
  close: () => void;
}) {
  const t = useTranslations('crm');
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    if (cached) return;
    let alive = true;
    const rows = async <T,>(url: string): Promise<T[]> => {
      const res = await fetch(url, { cache: 'no-store' }).catch(() => null);
      const data = res?.ok ? ((await res.json().catch(() => null)) as { rows?: T[] } | null) : null;
      return Array.isArray(data?.rows) ? data.rows : [];
    };
    void Promise.all([rows<MeetingLink>('/api/crm/meeting-links'), rows<InsertableLinks['documents'][number]>('/api/crm/documents')]).then(([meetings, documents]) => {
      if (alive) onLoaded({ meetings, documents: documents.map((d) => ({ id: d.id, name: d.name, filename: d.filename })) });
    });
    return () => {
      alive = false;
    };
  }, [cached, onLoaded]);

  function insertMeeting(m: MeetingLink) {
    onInsert(markdownLink(m.title, `${window.location.origin}/${locale}${m.path}`));
    close();
  }

  async function insertDocument(d: InsertableLinks['documents'][number]) {
    if (busy) return;
    setBusy(d.id);
    const res = await fetch(`/api/crm/documents/${d.id}/links`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ contactId: contactId ?? null }),
    }).catch(() => null);
    const data = res?.ok ? ((await res.json().catch(() => null)) as { token?: string } | null) : null;
    setBusy(null);
    if (data?.token) onInsert(markdownLink(d.name || d.filename, `${window.location.origin}/${locale}/view/${data.token}`));
    else onError();
    close();
  }

  if (!cached) {
    return (
      <button type="button" role="menuitem" className="atl-menu-item" disabled>
        {t('email.insert.loading')}
      </button>
    );
  }
  return (
    <>
      <p className="atl-menu-label">{t('email.insert.meetings')}</p>
      {cached.meetings.length === 0 && <p className="atl-menu-empty muted">{t('email.insert.noMeetings')}</p>}
      {cached.meetings.map((m) => (
        <button key={m.slug} type="button" role="menuitem" className="atl-menu-item" onClick={() => insertMeeting(m)} data-testid="timeline-email-insert-meeting">
          <span className="atl-menu-text">
            {m.title}
            <small className="atl-menu-hint">{t('meetings.duration', { min: m.durationMin })}</small>
          </span>
        </button>
      ))}
      <hr className="atl-menu-rule" />
      <p className="atl-menu-label">{t('email.insert.documents')}</p>
      {cached.documents.length === 0 && <p className="atl-menu-empty muted">{t('email.insert.noDocuments')}</p>}
      {cached.documents.map((d) => (
        <button key={d.id} type="button" role="menuitem" className="atl-menu-item" disabled={busy !== null} onClick={() => void insertDocument(d)} data-testid="timeline-email-insert-document">
          <span className="atl-menu-text">{d.name || d.filename}</span>
        </button>
      ))}
    </>
  );
}
