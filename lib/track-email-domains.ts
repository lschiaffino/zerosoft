/**
 * Track — mandar las respuestas a quien pidió algo por email desde la dirección propia del equipo
 * (soporte@empresa.com), como las "custom email addresses" de Linear Asks con DNS de salida.
 *
 * El dominio de la dirección propia se da de alta en el proveedor de email (Resend, API /domains), que devuelve los
 * registros DNS (SPF y DKIM) que hay que cargar. Además va un TXT de propiedad `_zerosoft-verify.<dominio>` con un
 * token de este workspace: los registros del proveedor son iguales para cualquiera que dé de alta el dominio, el TXT
 * no, así otro workspace no puede mandar como esa empresa. Queda verificado cuando están las dos cosas, y un dominio
 * verificado es de un solo workspace (índice único).
 *
 * Si el dominio no está verificado (o el proveedor lo rechaza al mandar), las respuestas salen con el remitente de la
 * app, como siempre. Sin una key de Resend que pueda administrar dominios no se puede dar de alta (`unavailable`).
 * TRACK_EMAIL_DOMAINS_FAKE=1: proveedor y DNS simulados (un dominio que empieza con "dns-ok." tiene todo cargado).
 *
 * Server-only.
 */
import { getDb } from './db';
import { isValidHostname } from './hosts';
import { hasOwnershipTxt, newVerifyToken, VERIFY_PREFIX, verifyTxtValue } from './link-domains';

export interface EmailDnsRecord {
  type: string;
  name: string;
  value: string;
  priority?: number;
  /** Lo que dice el proveedor de ese registro (verified, pending, failed…). */
  status?: string;
}

export interface EmailDomainRow {
  id: string;
  workspace_id: string;
  domain: string;
  provider_id: string | null;
  verify_token: string;
  status: string;
  records: string;
  reason: string | null;
  checked_at: string | null;
  verified_at: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface EmailDomainDto {
  id: string;
  domain: string;
  verified: boolean;
  records: EmailDnsRecord[];
  /** Por qué no está verificado todavía (txt_missing, dns_pending, provider_error). */
  reason: string | null;
  checkedAt: string | null;
  verifiedAt: string | null;
}

export class EmailDomainError extends Error {
  constructor(
    public code: 'unavailable' | 'invalid_domain' | 'domain_taken' | 'provider_error',
    public status: number,
  ) {
    super(code);
  }
}

const fake = () => process.env.TRACK_EMAIL_DOMAINS_FAKE === '1';

/** ¿Se pueden dar de alta dominios de salida en este servidor? */
export function emailDomainsAvailable(): boolean {
  return fake() || Boolean(process.env.RESEND_API_KEY?.trim());
}

/** El dominio de un email, en minúscula (null si no es un email válido). */
export function emailDomainOf(email: string | null | undefined): string | null {
  const domain = (email ?? '').trim().toLowerCase().split('@')[1] ?? '';
  return domain && isValidHostname(domain) ? domain : null;
}

function parseRecords(raw: string): EmailDnsRecord[] {
  try {
    const v = JSON.parse(raw || '[]') as unknown;
    return Array.isArray(v) ? (v as EmailDnsRecord[]) : [];
  } catch {
    return [];
  }
}

/** El TXT de propiedad del workspace, primero; después los del proveedor. */
export function domainRecords(row: Pick<EmailDomainRow, 'domain' | 'verify_token' | 'records'>): EmailDnsRecord[] {
  return [{ type: 'TXT', name: `${VERIFY_PREFIX}.${row.domain}`, value: verifyTxtValue(row.verify_token) }, ...parseRecords(row.records)];
}

export function domainDto(row: EmailDomainRow): EmailDomainDto {
  return {
    id: row.id,
    domain: row.domain,
    verified: row.status === 'verified',
    records: domainRecords(row),
    reason: row.status === 'verified' ? null : row.reason,
    checkedAt: row.checked_at,
    verifiedAt: row.verified_at,
  };
}

// ---------- Proveedor (Resend) ----------

interface ProviderDomain {
  id: string;
  status: string;
  records: EmailDnsRecord[];
}

function fakeDomain(domain: string): ProviderDomain {
  const ok = domain.startsWith('dns-ok.');
  const status = ok ? 'verified' : 'pending';
  return {
    id: `fake-${domain}`,
    status,
    records: [
      { type: 'MX', name: `send.${domain}`, value: 'feedback-smtp.us-east-1.amazonses.com', priority: 10, status },
      { type: 'TXT', name: `send.${domain}`, value: 'v=spf1 include:amazonses.com ~all', status },
      { type: 'TXT', name: `resend._domainkey.${domain}`, value: 'p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDfake', status },
    ],
  };
}

async function resend(path: string, init?: { method?: string; body?: unknown }): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(`https://api.resend.com${path}`, {
    method: init?.method ?? 'GET',
    headers: { authorization: `Bearer ${process.env.RESEND_API_KEY?.trim() ?? ''}`, 'content-type': 'application/json' },
    body: init?.body === undefined ? undefined : JSON.stringify(init.body),
    cache: 'no-store',
    signal: AbortSignal.timeout(10_000),
  });
  return { status: res.status, data: ((await res.json().catch(() => ({}))) ?? {}) as Record<string, unknown> };
}

function readProvider(data: Record<string, unknown>, domain: string): ProviderDomain | null {
  if (typeof data.id !== 'string') return null;
  const records = (Array.isArray(data.records) ? data.records : []) as Array<Record<string, unknown>>;
  return {
    id: data.id,
    status: String(data.status ?? 'pending'),
    records: records
      .filter((r) => typeof r.name === 'string' && typeof r.value === 'string')
      .map((r) => {
        const type = String(r.type ?? 'TXT');
        // Resend da el nombre relativo al dominio ("send", "resend._domainkey"): se muestra completo.
        const rel = String(r.name).replace(/\.$/, '');
        const name = rel === '@' || rel === '' ? domain : rel.toLowerCase().endsWith(`.${domain}`) || rel.toLowerCase() === domain ? rel : `${rel}.${domain}`;
        return { type, name, value: String(r.value), ...(typeof r.priority === 'number' ? { priority: r.priority } : {}), ...(typeof r.status === 'string' ? { status: r.status } : {}) };
      }),
  };
}

/** Da de alta el dominio en el proveedor (o trae el que ya estaba). Una key que solo manda contesta 401. */
async function providerCreate(domain: string): Promise<ProviderDomain> {
  if (fake()) return fakeDomain(domain);
  const created = await resend('/domains', { method: 'POST', body: { name: domain } }).catch(() => null);
  if (!created) throw new EmailDomainError('provider_error', 502);
  if (created.status === 401) throw new EmailDomainError('unavailable', 409);
  const fromCreate = created.status < 300 ? readProvider(created.data, domain) : null;
  if (fromCreate) return fromCreate;
  // Ya estaba dado de alta en la cuenta: se busca en la lista.
  const list = await resend('/domains').catch(() => null);
  if (!list || list.status === 401) throw new EmailDomainError(list ? 'unavailable' : 'provider_error', list ? 409 : 502);
  const hit = ((list.data.data as Array<Record<string, unknown>> | undefined) ?? []).find((d) => String(d.name).toLowerCase() === domain);
  if (!hit) throw new EmailDomainError('provider_error', 502);
  return providerGet(String(hit.id), domain);
}

async function providerGet(id: string, domain: string): Promise<ProviderDomain> {
  if (fake()) return fakeDomain(domain);
  const res = await resend(`/domains/${encodeURIComponent(id)}`).catch(() => null);
  const dom = res && res.status < 300 ? readProvider(res.data, domain) : null;
  if (!dom) throw new EmailDomainError(res?.status === 401 ? 'unavailable' : 'provider_error', res?.status === 401 ? 409 : 502);
  return dom;
}

async function providerVerify(id: string): Promise<void> {
  if (fake()) return;
  await resend(`/domains/${encodeURIComponent(id)}/verify`, { method: 'POST' }).catch(() => null);
}

async function ownershipOk(domain: string, token: string): Promise<boolean> {
  if (fake()) return domain.startsWith('dns-ok.');
  return hasOwnershipTxt(domain, token);
}

// ---------- Datos ----------

export async function getWorkspaceDomain(workspaceId: string, domain: string): Promise<EmailDomainRow | undefined> {
  return (await getDb().prepare('SELECT * FROM track_email_domains WHERE workspace_id = ? AND domain = ?').get(workspaceId, domain)) as EmailDomainRow | undefined;
}

export async function listWorkspaceDomains(workspaceId: string, domains: string[]): Promise<EmailDomainDto[]> {
  const unique = [...new Set(domains)];
  if (unique.length === 0) return [];
  const rows = (await getDb()
    .prepare(`SELECT * FROM track_email_domains WHERE workspace_id = ? AND domain IN (${unique.map(() => '?').join(', ')}) ORDER BY domain`)
    .all(workspaceId, ...unique)) as EmailDomainRow[];
  return rows.map(domainDto);
}

/** Da de alta el dominio para el workspace (si ya estaba, lo devuelve) con sus registros DNS. */
export async function setupEmailDomain(workspaceId: string, domain: string, actorId: string): Promise<EmailDomainDto> {
  if (!isValidHostname(domain)) throw new EmailDomainError('invalid_domain', 400);
  if (!emailDomainsAvailable()) throw new EmailDomainError('unavailable', 409);
  const existing = await getWorkspaceDomain(workspaceId, domain);
  if (existing) return domainDto(existing);
  const taken = await getDb().prepare("SELECT 1 AS x FROM track_email_domains WHERE domain = ? AND status = 'verified' AND workspace_id <> ?").get(domain, workspaceId);
  if (taken) throw new EmailDomainError('domain_taken', 409);
  const provider = await providerCreate(domain);
  const now = new Date().toISOString();
  await getDb()
    .prepare(
      `INSERT OR IGNORE INTO track_email_domains (id, workspace_id, domain, provider_id, verify_token, status, records, created_by, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?)`,
    )
    .run(crypto.randomUUID(), workspaceId, domain, provider.id, newVerifyToken(), JSON.stringify(provider.records), actorId, now, now);
  return domainDto((await getWorkspaceDomain(workspaceId, domain))!);
}

/** Mira el DNS: el TXT de propiedad del workspace y lo que dice el proveedor. Marca verificado si está todo. */
export async function checkEmailDomain(workspaceId: string, domain: string): Promise<EmailDomainDto | null> {
  const row = await getWorkspaceDomain(workspaceId, domain);
  if (!row) return null;
  const db = getDb();
  const now = new Date().toISOString();
  let status = 'pending';
  let reason: string | null = null;
  let records = row.records;
  try {
    if (!row.provider_id) throw new EmailDomainError('provider_error', 502);
    await providerVerify(row.provider_id);
    const provider = await providerGet(row.provider_id, row.domain);
    records = JSON.stringify(provider.records);
    const owned = await ownershipOk(row.domain, row.verify_token);
    if (!owned) reason = 'txt_missing';
    else if (provider.status !== 'verified') reason = 'dns_pending';
    else status = 'verified';
  } catch (err) {
    reason = err instanceof EmailDomainError && err.code === 'unavailable' ? 'unavailable' : 'provider_error';
  }
  try {
    await db
      .prepare('UPDATE track_email_domains SET status = ?, reason = ?, records = ?, checked_at = ?, verified_at = CASE WHEN ? = \'verified\' THEN COALESCE(verified_at, ?) ELSE NULL END, updated_at = ? WHERE id = ?')
      .run(status, reason, records, now, status, now, now, row.id);
  } catch (err) {
    // Otro workspace ya lo tiene verificado (índice único): queda pendiente con ese motivo.
    if (!/UNIQUE constraint failed/i.test(String(err))) throw err;
    await db.prepare("UPDATE track_email_domains SET status = 'pending', reason = 'domain_taken', checked_at = ?, updated_at = ? WHERE id = ?").run(now, now, row.id);
  }
  return domainDto((await getWorkspaceDomain(workspaceId, domain))!);
}

/** El proveedor rechazó un envío desde el dominio: vuelve a pendiente hasta que se mire el DNS otra vez. */
export async function markEmailDomainRejected(workspaceId: string, domain: string): Promise<void> {
  await getDb()
    .prepare("UPDATE track_email_domains SET status = 'pending', reason = 'send_rejected', updated_at = ? WHERE workspace_id = ? AND domain = ?")
    .run(new Date().toISOString(), workspaceId, domain);
}

/** ¿Las respuestas de esta dirección propia pueden salir desde ella? */
export async function verifiedSenderFor(workspaceId: string, customEmail: string | null | undefined): Promise<string | null> {
  const domain = emailDomainOf(customEmail);
  if (!domain || !customEmail) return null;
  const row = await getWorkspaceDomain(workspaceId, domain);
  return row?.status === 'verified' ? customEmail.trim().toLowerCase() : null;
}
