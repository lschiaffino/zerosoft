'use client';

import { useEffect, useState, type FormEvent } from 'react';
import { useLocale, useTranslations } from 'next-intl';
import CopyButton from '@/components/link/CopyButton';
import FormSection from '@/components/ui/FormSection';
import LocalText from '@/components/ui/LocalText';

interface CertDto {
  subject: string;
  notAfter: string;
  fingerprint: string;
}

interface ConnectionDto {
  idpEntityId: string;
  idpSsoUrl: string;
  idpSloUrl: string | null;
  metadataUrl: string | null;
  certs: CertDto[];
  enabled: boolean;
  enforce: boolean;
}

interface DomainDto {
  domain: string;
  verified: boolean;
  elsewhere: boolean;
  txtName: string;
  txtValue: string;
}

interface SettingsDto {
  licensed: boolean;
  sp?: { entityId: string; acsUrl: string; sloUrl: string; metadataUrl: string; loginUrl: string; certUrl: string; cert: CertDto | null };
  connection?: ConnectionDto | null;
  domains?: DomainDto[];
}

type Source = 'url' | 'xml' | 'manual';

const ERROR_KEYS = new Set([
  'invalid_cert',
  'weak_cert',
  'expired_cert',
  'invalid_xml',
  'invalid_metadata',
  'invalid_sso_url',
  'invalid_slo_url',
  'no_cert',
  'too_large',
  'invalid_entity_id',
  'invalid_metadata_url',
  'metadata_unreachable',
  'enforce_needs_enabled',
  'no_verified_domain',
  'domain_not_in_workspace',
  'txt_not_found',
  'rate_limited',
]);

function formatDate(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium' }).format(new Date(iso));
}

/**
 * Ajustes › Workspace › SSO SAML (ee/saml): los datos del SP para el IdP (ACS, entityID, SLO,
 * metadata y certificado de firma), los dominios probados por DNS, el IdP (metadata por URL o XML,
 * o a mano, y la URL de single logout), prender SSO y exigirlo. Solo owner y admins. Sin licencia
 * Enterprise con `sso`, solo lo dice.
 */
export default function SamlPanel() {
  const t = useTranslations('settings.workspaceForm.saml');
  const locale = useLocale();
  const [state, setState] = useState<'loading' | 'error' | 'unlicensed' | 'ready'>('loading');
  const [data, setData] = useState<SettingsDto | null>(null);
  const [source, setSource] = useState<Source>('url');
  const [metadataUrl, setMetadataUrl] = useState('');
  const [metadataXml, setMetadataXml] = useState('');
  const [entityId, setEntityId] = useState('');
  const [ssoUrl, setSsoUrl] = useState('');
  const [cert, setCert] = useState('');
  const [sloUrl, setSloUrl] = useState('');
  const [sloSaved, setSloSaved] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch('/api/teams/saml')
      .then(async (res) => {
        if (!res.ok) throw new Error(String(res.status));
        const body = (await res.json()) as SettingsDto;
        if (!alive) return;
        setData(body);
        setMetadataUrl(body.connection?.metadataUrl ?? '');
        setSloUrl(body.connection?.idpSloUrl ?? '');
        setState(body.licensed ? 'ready' : 'unlicensed');
      })
      .catch(() => alive && setState('error'));
    return () => {
      alive = false;
    };
  }, []);

  async function send(method: 'PUT' | 'POST' | 'DELETE', body?: unknown): Promise<boolean> {
    setBusy(true);
    setError(null);
    setSaved(false);
    const res = await fetch('/api/teams/saml', {
      method,
      headers: body ? { 'content-type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    }).catch(() => null);
    const out = res ? ((await res.json().catch(() => ({}))) as SettingsDto & { error?: string }) : null;
    setBusy(false);
    if (res?.ok && out?.licensed) {
      setData(out);
      setSloUrl(out.connection?.idpSloUrl ?? '');
      return true;
    }
    setError(out?.error && ERROR_KEYS.has(out.error) ? t(`errors.${out.error}`) : t('errors.generic'));
    return false;
  }

  async function onSaveIdp(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const body =
      source === 'url'
        ? { metadataUrl: metadataUrl.trim() }
        : source === 'xml'
          ? { metadataXml: metadataXml.trim() }
          : { idpEntityId: entityId.trim(), idpSsoUrl: ssoUrl.trim(), idpCert: cert.trim() };
    if (await send('PUT', body)) {
      setSaved(true);
      setMetadataXml('');
      setCert('');
    }
  }

  async function onSaveSlo(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    setSloSaved(false);
    if (await send('PUT', { idpSloUrl: sloUrl.trim() })) setSloSaved(true);
  }

  async function onToggle(next: { enabled?: boolean; enforce?: boolean }) {
    if (busy) return;
    await send('PUT', next);
  }

  async function onVerify(domain: string) {
    if (busy) return;
    await send('POST', { domain });
  }

  async function onDelete() {
    if (busy || !window.confirm(t('deleteConfirm'))) return;
    await send('DELETE');
  }

  const conn = data?.connection ?? null;
  const domains = data?.domains ?? [];
  const verifiedCount = domains.filter((d) => d.verified).length;

  return (
    <FormSection setting="workspace-saml" id="saml" title={t('title')} description={t('desc')} footer={<p className="ui-section-note">{t('note')}</p>}>
      <div data-testid="saml-panel" data-state={state}>
        {state === 'loading' && (
          <p className="st-muted" role="status">
            {t('loading')}
          </p>
        )}
        {state === 'error' && (
          <p className="ui-error" role="alert">
            {t('loadError')}
          </p>
        )}
        {state === 'unlicensed' && (
          <p className="st-muted" data-testid="saml-unlicensed">
            {t('notLicensed')}
          </p>
        )}
        {state === 'ready' && data?.sp && (
          <>
            <h3 className="label">{t('spTitle')}</h3>
            <p className="ui-help">{t('spHelp')}</p>
            {(
              [
                ['acs', t('acsUrl'), data.sp.acsUrl],
                ['entity', t('entityId'), data.sp.entityId],
                ['slo', t('sloUrl'), data.sp.sloUrl],
                ['login', t('loginUrl'), data.sp.loginUrl],
              ] as const
            ).map(([key, label, value]) => (
              <div className="ui-field" key={key}>
                <label className="label" htmlFor={`saml-${key}`}>
                  {label}
                </label>
                <div className="st-reveal-row">
                  <input id={`saml-${key}`} className="input data" readOnly value={value} data-testid={`saml-${key}`} />
                  <CopyButton text={value} className="btn btn-secondary btn-sm" />
                </div>
              </div>
            ))}
            <p>
              <a className="btn btn-secondary btn-sm" href={`${data.sp.metadataUrl}?download=1`} data-testid="saml-sp-metadata" download>
                {t('downloadMetadata')}
              </a>{' '}
              {data.sp.cert && (
                <a className="btn btn-secondary btn-sm" href={data.sp.certUrl} data-testid="saml-sp-cert" download>
                  {t('downloadCert')}
                </a>
              )}
            </p>
            {data.sp.cert && (
              <p className="ui-help" data-testid="saml-sp-cert-info">
                {t('certHelp')} {t('expires')} <LocalText>{formatDate(data.sp.cert.notAfter, locale)}</LocalText>
              </p>
            )}

            <h3 className="label">{t('domainsTitle')}</h3>
            {domains.length === 0 ? (
              <p className="ui-help" data-testid="saml-no-domains">
                {t('domainsNeeded')}
              </p>
            ) : (
              <ul className="st-saml-domains" data-testid="saml-domains">
                {domains.map((d) => (
                  <li key={d.domain} data-testid="saml-domain" data-domain={d.domain} data-verified={d.verified ? '1' : '0'}>
                    <span className="st-strong data">{d.domain}</span>{' '}
                    {d.verified ? <span className="badge badge-ok">{t('verified')}</span> : <span className="badge badge-ink">{t('notVerified')}</span>}
                    {!d.verified && (
                      <div className="ui-help">
                        {d.elsewhere ? <p>{t('elsewhere')}</p> : null}
                        <p>{t('txtHelp')}</p>
                        <div className="st-reveal-row">
                          <code className="data st-secret">{d.txtName}</code>
                          <CopyButton text={d.txtName} className="btn btn-secondary btn-sm" />
                        </div>
                        <div className="st-reveal-row">
                          <code className="data st-secret">{d.txtValue}</code>
                          <CopyButton text={d.txtValue} className="btn btn-secondary btn-sm" />
                        </div>
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={() => void onVerify(d.domain)}
                          disabled={busy}
                          aria-label={t('verifyOf', { domain: d.domain })}
                          data-testid="saml-domain-verify"
                        >
                          {t('verify')}
                        </button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            )}

            <h3 className="label">{t('idpTitle')}</h3>
            {conn ? (
              <dl className="st-saml-idp" data-testid="saml-idp-summary">
                <dt>{t('idpEntityId')}</dt>
                <dd className="data">{conn.idpEntityId}</dd>
                <dt>{t('idpSsoUrl')}</dt>
                <dd className="data">{conn.idpSsoUrl}</dd>
                {conn.idpSloUrl && (
                  <>
                    <dt>{t('idpSloUrl')}</dt>
                    <dd className="data" data-testid="saml-idp-slo-summary">
                      {conn.idpSloUrl}
                    </dd>
                  </>
                )}
                {conn.certs.map((c) => (
                  <div key={c.fingerprint}>
                    <dt>{t('cert')}</dt>
                    <dd className="data">
                      {c.subject} · {t('expires')} <LocalText>{formatDate(c.notAfter, locale)}</LocalText>
                    </dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p className="ui-help" data-testid="saml-no-idp">
                {t('noIdp')}
              </p>
            )}

            <form onSubmit={onSaveIdp} data-testid="saml-idp-form">
              <div className="ui-field">
                <label className="label" htmlFor="saml-source">
                  {t('source')}
                </label>
                <select id="saml-source" className="input" value={source} onChange={(e) => setSource(e.target.value as Source)} data-testid="saml-source">
                  <option value="url">{t('sourceUrl')}</option>
                  <option value="xml">{t('sourceXml')}</option>
                  <option value="manual">{t('sourceManual')}</option>
                </select>
              </div>
              {source === 'url' && (
                <div className="ui-field">
                  <label className="label" htmlFor="saml-metadata-url">
                    {t('metadataUrl')}
                  </label>
                  <input
                    id="saml-metadata-url"
                    className="input"
                    type="url"
                    value={metadataUrl}
                    onChange={(e) => setMetadataUrl(e.target.value)}
                    placeholder="https://"
                    autoComplete="off"
                    spellCheck={false}
                    data-testid="saml-metadata-url"
                  />
                </div>
              )}
              {source === 'xml' && (
                <div className="ui-field">
                  <label className="label" htmlFor="saml-metadata-xml">
                    {t('metadataXml')}
                  </label>
                  <textarea
                    id="saml-metadata-xml"
                    className="input data"
                    rows={6}
                    value={metadataXml}
                    onChange={(e) => setMetadataXml(e.target.value)}
                    autoComplete="off"
                    spellCheck={false}
                    data-testid="saml-metadata-xml"
                  />
                </div>
              )}
              {source === 'manual' && (
                <>
                  <div className="ui-field">
                    <label className="label" htmlFor="saml-idp-entity">
                      {t('idpEntityId')}
                    </label>
                    <input id="saml-idp-entity" className="input" value={entityId} onChange={(e) => setEntityId(e.target.value)} autoComplete="off" spellCheck={false} data-testid="saml-idp-entity" />
                  </div>
                  <div className="ui-field">
                    <label className="label" htmlFor="saml-idp-sso">
                      {t('idpSsoUrl')}
                    </label>
                    <input
                      id="saml-idp-sso"
                      className="input"
                      type="url"
                      value={ssoUrl}
                      onChange={(e) => setSsoUrl(e.target.value)}
                      placeholder="https://"
                      autoComplete="off"
                      spellCheck={false}
                      data-testid="saml-idp-sso"
                    />
                  </div>
                  <div className="ui-field">
                    <label className="label" htmlFor="saml-idp-cert">
                      {t('cert')}
                    </label>
                    <textarea
                      id="saml-idp-cert"
                      className="input data"
                      rows={5}
                      value={cert}
                      onChange={(e) => setCert(e.target.value)}
                      placeholder="-----BEGIN CERTIFICATE-----"
                      autoComplete="off"
                      spellCheck={false}
                      data-testid="saml-idp-cert"
                    />
                  </div>
                </>
              )}
              <button type="submit" className="btn btn-primary" disabled={busy} aria-busy={busy || undefined} data-testid="saml-save">
                {t('save')}
              </button>
              {saved && (
                <p className="ui-help" role="status" data-testid="saml-saved">
                  {t('saved')}
                </p>
              )}
            </form>

            {error && (
              <p className="ui-error" role="alert" data-testid="saml-error">
                {error}
              </p>
            )}

            {conn && (
              <form onSubmit={onSaveSlo} data-testid="saml-slo-form">
                <div className="ui-field">
                  <label className="label" htmlFor="saml-idp-slo">
                    {t('idpSloUrl')}
                  </label>
                  <input
                    id="saml-idp-slo"
                    className="input"
                    type="url"
                    value={sloUrl}
                    onChange={(e) => {
                      setSloUrl(e.target.value);
                      setSloSaved(false);
                    }}
                    placeholder="https://"
                    autoComplete="off"
                    spellCheck={false}
                    aria-describedby="saml-idp-slo-help"
                    data-testid="saml-idp-slo"
                  />
                  <p className="ui-help" id="saml-idp-slo-help">
                    {t('idpSloHelp')}
                  </p>
                </div>
                <button type="submit" className="btn btn-secondary btn-sm" disabled={busy} aria-busy={busy || undefined} data-testid="saml-slo-save">
                  {t('sloSave')}
                </button>
                {sloSaved && (
                  <p className="ui-help" role="status" data-testid="saml-slo-saved">
                    {t('saved')}
                  </p>
                )}
              </form>
            )}

            {conn && (
              <>
                <label className="ui-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={conn.enabled}
                    disabled={busy || (!conn.enabled && verifiedCount === 0)}
                    onChange={(e) => void onToggle({ enabled: e.target.checked, ...(e.target.checked ? {} : { enforce: false }) })}
                    data-testid="saml-enabled"
                  />
                  {t('enabled')}
                </label>
                <p className="ui-help">{verifiedCount === 0 ? t('enabledNeedsDomain') : t('enabledHelp')}</p>
                <label className="ui-switch">
                  <input
                    type="checkbox"
                    role="switch"
                    checked={conn.enforce}
                    disabled={busy || !conn.enabled}
                    onChange={(e) => void onToggle({ enforce: e.target.checked })}
                    data-testid="saml-enforce"
                  />
                  {t('enforce')}
                </label>
                <p className="ui-help">{t('enforceHelp')}</p>
                <p>
                  <button type="button" className="btn btn-ghost btn-danger btn-sm" onClick={() => void onDelete()} disabled={busy} data-testid="saml-delete">
                    {t('delete')}
                  </button>
                </p>
              </>
            )}
          </>
        )}
      </div>
    </FormSection>
  );
}
