'use client';

import { useEffect, useState } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import type { ThreadDto } from '@/lib/inbox/types';
import type { EmailCompanyDto, EmailPersonDto, EmailProfile, ProfileKind } from '@/lib/inbox/email-person';
import Avatar from '@/components/groups/wa/Avatar';
import DetailsTabs from '@/components/groups/wa/DetailsTabs';
import { BriefcaseIcon, ChatIcon, Close, CopyIcon, GroupIcon, InfoIcon, LinkIcon, Note } from '@/components/groups/wa/icons';
import ThreadTeam, { TEAM_TAB } from './ThreadTeam';
import { api, longWhen } from './api';
import { formatPhone } from './wa/util';
import ThreadNotes from './wa/ThreadNotes';
import InboxCrm from './wa/InboxCrm';

/** Nombres de las redes: marcas, iguales en los tres idiomas. */
const NETWORK: Record<ProfileKind, string> = {
  linkedin: 'LinkedIn',
  x: 'X',
  github: 'GitHub',
  instagram: 'Instagram',
  facebook: 'Facebook',
  youtube: 'YouTube',
  tiktok: 'TikTok',
  calendly: 'Calendly',
  cal: 'Cal.com',
};

/** Links a perfiles (de la persona o de su empresa): la red y el usuario, en otra pestaña. */
function ProfileList({ profiles, testId }: { profiles: EmailProfile[]; testId: string }) {
  return (
    <ul className="ib-person-list">
      {profiles.map((p) => (
        <li key={p.url}>
          <a className="ib-person-link" href={p.url} target="_blank" rel="noopener noreferrer nofollow" data-testid={testId} data-kind={p.kind}>
            <span className="ib-person-net">{NETWORK[p.kind]}</span>
            <span className="ib-person-handle" dir="ltr">
              {p.handle}
            </span>
          </a>
        </li>
      ))}
    </ul>
  );
}

/**
 * La persona de un hilo de correo, al costado de la conversación (como el panel de Superhuman): nombre y dirección
 * (un clic la copia), la web de su empresa, sus perfiles y su teléfono tomados de la firma de sus correos (con
 * "Escribirle por WhatsApp"), cuántos correos se mandaron y los otros hilos con ella. Pestañas Notas y CRM como en
 * el panel de un chat de WhatsApp. Lo arma lib/inbox/email-person.ts con los correos de la bandeja.
 */
export default function EmailPersonPanel({
  thread,
  me = '',
  whatsapp,
  onClose,
  onOpenThread,
  onStartChat,
  onSearch,
  onError,
  onToast,
}: {
  thread: ThreadDto;
  me?: string;
  /** Hay un WhatsApp conectado: el teléfono de la firma ofrece abrir el chat. */
  whatsapp: boolean;
  onClose: () => void;
  onOpenThread: (id: string) => void;
  onStartChat: (phone: string) => void | Promise<void>;
  /** "Ver todas": la búsqueda de la bandeja con sus correos. */
  onSearch: (q: string) => void;
  onError: (code: string) => void;
  onToast: (text: string) => void;
}) {
  const t = useTranslations('inbox.person');
  const tdet = useTranslations('groups.wa.details');
  const tteam = useTranslations('inbox.team');
  const locale = useLocale();
  const [person, setPerson] = useState<EmailPersonDto | null>(null);
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [company, setCompany] = useState<EmailCompanyDto | null>(null);

  useEffect(() => {
    let live = true;
    setPerson(null);
    setFailed(false);
    void api<{ person: EmailPersonDto }>(`/api/inbox/threads/${thread.id}/wa?part=sender`).then((r) => {
      if (!live) return;
      if (r.ok) setPerson(r.data.person);
      else setFailed(true);
    });
    return () => {
      live = false;
    };
  }, [thread.id, retry]);

  // Su empresa (lo que publica el sitio de su dominio): llega después, sin frenar el resto del panel.
  const domain = person?.domain ?? '';
  useEffect(() => {
    let live = true;
    setCompany(null);
    if (!domain) return;
    void api<{ company: EmailCompanyDto | null }>(`/api/inbox/threads/${thread.id}/wa?part=senderCompany`).then((r) => {
      if (live && r.ok) setCompany(r.data.company);
    });
    return () => {
      live = false;
    };
  }, [thread.id, domain]);

  const name = person?.name || thread.title || thread.handle;
  // Rubro, cantidad de personas y ciudad de la empresa, los que publique.
  const companyFacts = (c: EmailCompanyDto) =>
    [c.industry, c.employees ? t('employees', { n: c.employees }) : '', [c.city, c.country].filter(Boolean).join(', ')].filter(Boolean);
  const copy = async (text: string, done: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(done);
    } catch {
      onError('generic');
    }
  };

  const info = !person ? (
    <section className="ib-wa-card" aria-busy={!failed || undefined}>
      {failed ? (
        <>
          <p className="ib-wa-muted" role="alert">
            {t('loadError')}
          </p>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => setRetry((n) => n + 1)}>
            {t('retry')}
          </button>
        </>
      ) : (
        <p className="ib-wa-muted">{t('loading')}</p>
      )}
    </section>
  ) : (
    <>
      {(person.domain || person.phones.length > 0) && (
        <section className="ib-wa-card ib-person-facts">
          {person.domain && (
            <>
              <h3 className="ib-wa-card-title">{t('company')}</h3>
              {company && (
                <div className="ib-person-company" data-testid="person-company">
                  <p className="ib-person-company-name" dir="auto">
                    {company.name}
                  </p>
                  {company.description && (
                    <p className="ib-person-company-desc" dir="auto">
                      {company.description}
                    </p>
                  )}
                  {companyFacts(company).length > 0 && <p className="ib-wa-muted">{companyFacts(company).join(' · ')}</p>}
                </div>
              )}
              <a className="ib-person-link" href={`https://${person.domain}`} target="_blank" rel="noopener noreferrer nofollow" data-testid="person-website" aria-label={`${t('website')}: ${person.domain}`}>
                <LinkIcon size={18} />
                <span>{person.domain}</span>
              </a>
              {company && company.profiles.length > 0 && <ProfileList profiles={company.profiles} testId="company-profile" />}
            </>
          )}
          {person.phones.length > 0 && (
            <>
              <h3 className="ib-wa-card-title">{t('phones')}</h3>
              <ul className="ib-person-list">
                {person.phones.map((p) => (
                  <li key={p} className="ib-person-phone">
                    <button type="button" className="ib-person-link" onClick={() => void copy(`+${p}`, t('phoneCopied'))} aria-label={`${t('copyPhone')}: ${formatPhone(p)}`} title={t('copyPhone')}>
                      <CopyIcon size={16} />
                      <span dir="ltr">{formatPhone(p)}</span>
                    </button>
                    {whatsapp && (
                      <button type="button" className="btn btn-ghost btn-sm" data-testid="person-whatsapp" onClick={() => void onStartChat(p)}>
                        <ChatIcon size={16} /> {t('whatsapp')}
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>
      )}
      <section className="ib-wa-card" data-testid="person-profiles">
        <h3 className="ib-wa-card-title">{t('profiles')}</h3>
        {person.profiles.length ? (
          <>
            <ProfileList profiles={person.profiles} testId="person-profile" />
            <p className="ib-wa-muted">{t('profilesHelp')}</p>
          </>
        ) : (
          <p className="ib-wa-muted">{t('noProfiles')}</p>
        )}
      </section>
      <section className="ib-wa-card" data-testid="person-history">
        <h3 className="ib-wa-card-title">{t('history')}</h3>
        <p className="ib-person-stats">
          {t('stats', { received: person.received, sent: person.sent })}
          {person.firstAt && <span className="ib-wa-muted"> · {t('since', { when: longWhen(person.firstAt, locale) })}</span>}
        </p>
        <h3 className="ib-wa-card-title">{t('threads')}</h3>
        {person.threads.length ? (
          <ul className="ib-wa-rows" data-testid="person-threads">
            {person.threads.map((th) => (
              <li key={th.id}>
                <button type="button" className="ib-wa-row" onClick={() => onOpenThread(th.id)} data-testid="person-thread">
                  <span className="ib-wa-row-main">
                    <span className="ib-wa-row-name" dir="auto">
                      {th.subject || name}
                    </span>
                    {th.lastMessageAt && <span className="ib-wa-muted">{longWhen(th.lastMessageAt, locale)}</span>}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="ib-wa-muted">{t('noThreads')}</p>
        )}
        {person.threadCount > 0 && (
          <button type="button" className="btn btn-ghost btn-sm ib-person-all" onClick={() => onSearch(`from:${person.email}`)}>
            {person.threadCount > person.threads.length ? `${t('searchAll')} (${t('moreThreads', { n: person.threadCount - person.threads.length })})` : t('searchAll')}
          </button>
        )}
      </section>
    </>
  );

  return (
    <aside className="ib-wa-details ib-person" aria-label={t('title')} data-testid="email-person-panel">
      <header className="ib-wa-details-bar">
        <button type="button" className="wa-icon-btn" onClick={onClose} aria-label={t('close')} title={t('close')}>
          <Close size={22} />
        </button>
        <h2>{t('title')}</h2>
      </header>
      <div className="ib-wa-details-body">
        <section className="ib-wa-card ib-wa-hero">
          <Avatar name={name} kind="dm" seed={thread.handle || thread.id} size={112} />
          <p className="ib-wa-hero-name" dir="auto" data-testid="person-name">
            {name}
          </p>
          {(person?.email || thread.handle) && (
            <p className="ib-wa-hero-sub">
              <button type="button" className="wa-phone-copy" onClick={() => void copy(person?.email || thread.handle, t('emailCopied'))} aria-label={`${t('copyEmail')}: ${person?.email || thread.handle}`} title={t('copyEmail')} data-testid="person-email">
                {person?.email || thread.handle}
              </button>
            </p>
          )}
        </section>
        <DetailsTabs
          storageKey={`zs-inbox-person-tab:${me}`}
          label={tdet('tabsLabel')}
          tabs={[
            { id: 'info', label: tdet('tabs.info'), icon: <InfoIcon size={18} />, content: info },
            { id: 'notes', label: tdet('tabs.notes'), icon: <Note size={18} />, content: <ThreadNotes key={thread.id} threadId={thread.id} /> },
            { id: TEAM_TAB, label: tteam('tab'), icon: <GroupIcon size={18} />, content: <ThreadTeam key={thread.id} threadId={thread.id} onError={onError} /> },
            { id: 'crm', label: tdet('tabs.crm'), icon: <BriefcaseIcon size={18} />, content: <InboxCrm key={thread.id} threadId={thread.id} onError={onError} /> },
          ]}
        />
      </div>
    </aside>
  );
}
