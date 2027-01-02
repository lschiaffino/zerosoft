/**
 * Inbox: Gmail por OAuth (el mismo cliente de Google de la suite). Sincroniza
 * la bandeja por hilos con la API de Gmail, manda respuestas en el mismo hilo
 * y refleja en Gmail lo que se hace acá: Hecho saca el hilo de la bandeja
 * (etiqueta INBOX) y leído / no leído mueve UNREAD.
 *
 * Los tokens van cifrados en inbox_accounts.config. Sin SDK: fetch directo
 * (los tests lo mockean). En tests y demo (INBOX_FAKE=1) una cuenta falsa con
 * hilos de ejemplo y envíos en memoria.
 */
import { parseListUnsubscribe, unsubOfMeta, type UnsubInfo } from './unsubscribe-header';
import { buildMime, gmailAttachmentBytes, gmailPartsBytes, gmailSend, inlinePartIds, parseAddressList, parseGmailMessage, type GmailAttachmentRef, type MimeInlineImage, type ParsedGmailMessage } from '../gmail';
import type { InlineImageRef } from './email-format';
import { googleAuthUrl, gmailRedirectUri } from '../integrations';
import { getDb } from '../db';
import { seal } from '../secret-box';
import {
  addMessage,
  createAccount,
  findThread,
  listAccounts,
  nowIso,
  readAccountConfig,
  setAccountState,
  upsertThread,
  writeAccountConfig,
  type AccountRow,
  type ThreadRow,
} from './core';
import { InboxError } from './types';
import { backFromBin, inInboxNow, type EmailBin } from './email-bin';
import { wantsReceipts, type EmailComposeInput, type EmailSendOpts, type QuotedEmail } from './email-provider';
import { moveToBcc, replyRecipients } from './reply-recipients';
import { fromHeader, resolveFrom, sendAsAddresses, sendAsStale, serializeSendAs, type SendAsAddress } from './send-as';
import { FAKE_GOOGLE_INVITE_UID } from '../google-calendar-fake';

const GMAIL_API = 'https://gmail.googleapis.com/gmail/v1/users/me';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export const INBOX_GMAIL_SCOPES = 'openid email https://www.googleapis.com/auth/gmail.modify https://www.googleapis.com/auth/gmail.send';
/** Prefijo del state: el callback de Gmail de la suite lo reconoce y lo pasa a Inbox. */
export const INBOX_STATE_PREFIX = 'inbox.';
export const INBOX_STATE_COOKIE = 'zs-inbox-gmail-state';

export function inboxFakeAllowed(): boolean {
  if (process.env.INBOX_FAKE !== '1') return false;
  return process.env.NODE_ENV === 'test' || process.env.DEMO_MODE === 'true';
}

export function gmailAvailable(): boolean {
  return inboxFakeAllowed() || Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
}

export function inboxGmailAuthUrl(state: string): string {
  return googleAuthUrl({ redirectUri: gmailRedirectUri(), scope: INBOX_GMAIL_SCOPES, state });
}

type GmailConfig = {
  accessToken: string;
  refreshToken: string;
  expiresAt: number;
  scope: string;
};

interface TokenResponse {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  scope?: string;
  error?: string;
}

async function tokenRequest(params: Record<string, string>): Promise<TokenResponse> {
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  }).catch(() => null);
  if (!res) return { error: 'network_error' };
  return (await res.json().catch(() => ({ error: 'bad_response' }))) as TokenResponse;
}

async function accessToken(account: AccountRow): Promise<string> {
  const cfg = readAccountConfig<GmailConfig>(account);
  if (cfg.accessToken && (cfg.expiresAt ?? 0) > Date.now() + 60_000) return cfg.accessToken;
  if (!cfg.refreshToken) throw new InboxError('gmail_reconnect', 409);
  const tok = await tokenRequest({
    grant_type: 'refresh_token',
    refresh_token: cfg.refreshToken,
    client_id: process.env.GOOGLE_CLIENT_ID ?? '',
    client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
  });
  if (!tok.access_token) {
    await setAccountState(account.id, { status: 'error', error: 'gmail_reconnect' });
    throw new InboxError('gmail_reconnect', 409);
  }
  const next = { ...cfg, accessToken: tok.access_token, expiresAt: Date.now() + (tok.expires_in ?? 3600) * 1000 };
  await writeAccountConfig(account.id, next);
  account.config = seal(JSON.stringify(next));
  return tok.access_token;
}

class GmailHttpError extends Error {
  constructor(public status: number) {
    super(`gmail_${status}`);
  }
}

async function gmail<T>(token: string, path: string, init: RequestInit = {}): Promise<T> {
  const res = await fetch(`${GMAIL_API}${path}`, { ...init, headers: { authorization: `Bearer ${token}`, ...(init.headers ?? {}) } }).catch(() => null);
  if (!res) throw new GmailHttpError(0);
  if (!res.ok) throw new GmailHttpError(res.status);
  return (await res.json().catch(() => ({}))) as T;
}

/**
 * Callback de OAuth (lo llama /api/integrations/gmail/callback cuando el state
 * empieza con "inbox."): cambia el code por tokens y crea o actualiza la
 * cuenta de Gmail de la persona.
 */
export async function completeGmailConnect(owner: string, code: string): Promise<AccountRow> {
  const tok = await tokenRequest({
    grant_type: 'authorization_code',
    code,
    client_id: process.env.GOOGLE_CLIENT_ID ?? '',
    client_secret: process.env.GOOGLE_CLIENT_SECRET ?? '',
    redirect_uri: gmailRedirectUri(),
  });
  if (!tok.access_token) throw new InboxError('gmail_denied', 400);
  const scopes = (tok.scope ?? '').split(/\s+/);
  if (!scopes.includes('https://www.googleapis.com/auth/gmail.modify')) throw new InboxError('gmail_scope', 400);
  const profile = await gmail<{ emailAddress?: string }>(tok.access_token, '/profile').catch(() => ({ emailAddress: '' }));
  const email = String(profile.emailAddress ?? '').toLowerCase();
  if (!email) throw new InboxError('gmail_denied', 400);
  const existing = (await listAccounts(owner)).find((a) => a.kind === 'gmail' && a.address === email);
  const account = existing ?? (await createAccount(owner, { kind: 'gmail', provider: 'google', label: email, address: email }));
  const prev = readAccountConfig<GmailConfig>(account);
  await writeAccountConfig(account.id, {
    accessToken: tok.access_token,
    refreshToken: tok.refresh_token || prev.refreshToken || '',
    expiresAt: Date.now() + (tok.expires_in ?? 3600) * 1000,
    scope: tok.scope ?? '',
  });
  await setAccountState(account.id, { status: 'connected', error: '', provider: 'google' });
  // Los alias "Enviar como" (hola@, ventas@...): el campo de respuesta ofrece elegir desde cuál sale.
  await refreshSendAs(account, tok.access_token).catch(() => null);
  // Cuenta nueva: además de la bandeja reciente, todo el correo viejo entra en segundo plano (una vez por cuenta).
  if (!existing) {
    const { ensureAutoImport } = await import('./import-jobs');
    await ensureAutoImport(account, 'gmail').catch(() => null);
  }
  return account;
}

/** Cuenta de Gmail falsa (tests y demo): queda conectada con hilos de ejemplo. */
export async function connectFakeGmail(owner: string): Promise<AccountRow> {
  if (!inboxFakeAllowed()) throw new InboxError('gmail_unavailable', 503);
  const email = 'me@example.test';
  const existing = (await listAccounts(owner)).find((a) => a.kind === 'gmail' && a.address === email);
  const account = existing ?? (await createAccount(owner, { kind: 'gmail', provider: 'fake', label: email, address: email }));
  await setAccountState(account.id, { status: 'connected', error: '', provider: 'fake' });
  return account;
}

/** Revoca el token en Google (si se puede) y deja la cuenta sin credenciales. */
export async function disconnectGmail(account: AccountRow): Promise<void> {
  const cfg = readAccountConfig<GmailConfig>(account);
  const token = cfg.refreshToken || cfg.accessToken;
  if (token && account.provider === 'google') {
    await fetch(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST' }).catch(() => null);
  }
  await writeAccountConfig(account.id, {});
  await setAccountState(account.id, { status: 'disconnected', error: '', sync_cursor: '' });
}

// ---------------------------------------------------------------------------
// Sync
// ---------------------------------------------------------------------------

/** "Ana Pérez <ana@x.com>" → { name: "Ana Pérez", email: "ana@x.com" }. */
export function splitAddress(header: string): { name: string; email: string } {
  const email = parseAddressList(header)[0] ?? '';
  const name = header
    .replace(/<[^>]*>/, '')
    .replace(/["']/g, '')
    .trim();
  return { name: name && name !== email ? name : email, email };
}

/** Texto plano de un correo: el text/plain, o el HTML sin etiquetas. */
export function emailText(m: Pick<ParsedGmailMessage, 'text' | 'html' | 'snippet'>): string {
  if (m.text.trim()) return m.text.replace(/\r\n/g, '\n').trim();
  if (m.html.trim()) {
    return m.html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|tr|li|h\d)>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&nbsp;/g, ' ')
      .replace(/&amp;/g, '&')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }
  return m.snippet;
}

interface GmailThreadRes {
  id: string;
  messages?: Array<Parameters<typeof parseGmailMessage>[0]>;
}

/** Guarda un hilo de Gmail (mensajes nuevos, etiquetas de bandeja y no leído). */
export async function applyGmailThread(account: AccountRow, threadId: string, messages: ParsedGmailMessage[], opts: { initial?: boolean } = {}): Promise<ThreadRow | null> {
  if (!messages.length) return null;
  const me = account.address.toLowerCase();
  const sorted = [...messages].sort((a, b) => a.internalDate.localeCompare(b.internalDate));
  const isMine = (m: ParsedGmailMessage) => m.labelIds.includes('SENT') || splitAddress(m.from).email === me;
  // El hilo lleva el nombre de la otra persona: el último que escribió, o a quien le escribí.
  const lastOther = [...sorted].reverse().find((m) => !isMine(m));
  const counterpart = lastOther ? splitAddress(lastOther.from) : splitAddress(sorted[sorted.length - 1].to);
  const existed = await findThread(account.id, threadId);
  const thread = await upsertThread(account, { externalId: threadId, kind: 'email', title: counterpart.name, handle: counterpart.email });
  // El correo entrante más nuevo que se guardó ahora (no en la carga inicial): pasa por las etiquetas por IA.
  let incomingAt = '';
  for (const m of sorted) {
    const mine = isMine(m);
    const from = splitAddress(m.from);
    const added = await addMessage(thread, {
      externalId: m.id,
      fromMe: mine,
      senderName: mine ? '' : from.name,
      senderHandle: mine ? '' : from.email,
      subject: m.subject,
      body: emailText(m),
      emailTo: m.to,
      emailCc: m.cc,
      emailMessageId: m.messageId,
      sentAt: m.internalDate,
      history: opts.initial || !existed,
      read: !m.labelIds.includes('UNREAD'),
      // Un correo propio que llega por la sincronización salió de Gmail (u otro programa), no de acá.
      ...(mine ? { viaDevice: true } : {}),
      // Los adjuntos y las imágenes del HTML (cid:): solo la referencia (parte, nombre, tipo, tamaño); el archivo se pide
      // a Gmail al bajarlo o al armar el documento del correo.
      ...(hasRefs(m, mine) ? { meta: JSON.stringify(storedRefs(m, mine)) } : {}),
    });
    if (added && !mine && !opts.initial) incomingAt = m.internalDate;
    // El HTML del correo recibido, para verlo con formato (lib/inbox/email-html.ts). Lo mandado desde acá ya está como texto.
    if (!mine && m.html.trim()) {
      const { storeEmailHtml } = await import('./email-html');
      await storeEmailHtml(account.owner_id, thread.id, m.id, m.html).catch(() => null);
    }
    // Un correo guardado antes de leer adjuntos: al volver a pasar por el hilo, se completan (solo si no tiene meta).
    if (hasRefs(m, mine)) {
      await getDb()
        .prepare("UPDATE inbox_messages SET meta = ? WHERE thread_id = ? AND external_id = ? AND (meta IS NULL OR meta = '')")
        .run(JSON.stringify(storedRefs(m, mine)), thread.id, m.id);
      // Uno guardado antes de leer List-Unsubscribe (con meta de adjuntos): se le suma la baja, sin tocar lo demás.
      if (!mine && m.unsub) {
        await getDb()
          .prepare("UPDATE inbox_messages SET meta = json_set(meta, '$.unsub', json(?)) WHERE thread_id = ? AND external_id = ? AND json_valid(meta) AND json_extract(meta, '$.unsub') IS NULL")
          .run(JSON.stringify(m.unsub), thread.id, m.id);
      }
    }
  }
  // Gmail manda: si en Gmail ya no está en la bandeja, acá queda en Hecho; leído igual.
  const inInbox = sorted.some((m) => m.labelIds.includes('INBOX'));
  // Uno mandado a la papelera o al spam desde acá que el proveedor volvió a poner en la bandeja (una respuesta nueva,
  // o se lo recuperó en Gmail u Outlook): vuelve a Inbox (lib/inbox/email-bin.ts).
  // Mientras sigue en la papelera o el spam, Hecho no se toca: recuperarlo lo devuelve a donde estaba.
  const inBin = !!existed?.email_bin && !(inInboxNow(sorted.map((m) => m.labelIds)) && (await backFromBin(thread.id)));
  const unread = sorted.filter((m) => m.labelIds.includes('UNREAD')).length;
  if (inBin) await getDb().prepare('UPDATE inbox_threads SET unread = ? WHERE id = ?').run(unread, thread.id);
  else
    await getDb()
      .prepare(
        `UPDATE inbox_threads SET done_at = CASE WHEN ? = 1 THEN NULL WHEN done_at IS NULL THEN ? ELSE done_at END, unread = ? WHERE id = ?`,
      )
      .run(inInbox ? 1 : 0, nowIso(), unread, thread.id);
  // Un remitente bloqueado (lib/inbox/subscriptions.ts): si lo último del hilo es suyo, va a Hecho y leído, también en
  // el proveedor (así la próxima sincronización no lo vuelve a la bandeja), y no pasa por las etiquetas por IA.
  const newest = sorted[sorted.length - 1];
  if (!isMine(newest)) {
    const { isSenderBlocked } = await import('./subscriptions');
    if (await isSenderBlocked(account.owner_id, splitAddress(newest.from).email)) {
      await getDb().prepare('UPDATE inbox_threads SET done_at = COALESCE(done_at, ?), unread = 0 WHERE id = ?').run(nowIso(), thread.id);
      if (inInbox || unread) {
        const { emailProvider } = await import('./email-provider');
        await emailProvider(account).pushLabels(account, threadId, { remove: ['INBOX', 'UNREAD'] }).catch(() => null);
      }
      incomingAt = '';
    }
  }
  if (incomingAt) {
    const { enqueueIncomingEmail } = await import('./ai-labels');
    await enqueueIncomingEmail(thread, incomingAt).catch(() => null);
  }
  return thread;
}

const FAKE_THREADS: Array<{ id: string; from: string; subject: string; text: string; html?: string; attachments?: GmailAttachmentRef[]; listUnsubscribe?: [string, string] }> = [
  {
    id: 'fake-t1',
    from: 'Ana Pérez <ana@example.test>',
    subject: 'Contrato de alquiler',
    text: 'Hola, te mando el contrato para que lo revises. Avisame si está todo bien.',
    attachments: [
      { part: '1', name: 'contrato-alquiler.pdf', type: 'application/pdf', size: 48_213 },
      { part: '2', name: 'planos-del-departamento.zip', type: 'application/zip', size: 12_400_000 },
    ],
  },
  {
    id: 'fake-t2',
    from: 'Banco <avisos@banco.example.test>',
    subject: 'Tu resumen de cuenta',
    text: 'Ya está disponible tu resumen del mes.',
    // Un correo con formato, como los de verdad: un link, una imagen de afuera, la firma como imagen del propio correo
    // (cid:) y un script (que no tiene que correr).
    html: '<h1 style="color:#0a5">Tu resumen</h1><p>Ya está disponible tu <b>resumen del mes</b>.</p><p><a href="https://banco.example.test/resumen" target="_self">Ver resumen</a></p><img src="https://img.example.test/logo.png" alt="Logo del banco" width="120"><p><img src="cid:firma@banco.example.test" alt="Firma del banco" width="48" height="48"></p><script>document.body.dataset.ran="1"</script>',
    attachments: [{ part: '2', name: 'firma.png', type: 'image/png', size: 70, cid: 'firma@banco.example.test' }],
    // Avisos de una lista: la baja en un clic (RFC 8058) y por correo.
    listUnsubscribe: ['<https://banco.example.test/baja?u=demo>, <mailto:baja@banco.example.test?subject=unsubscribe>', 'List-Unsubscribe=One-Click'],
  },
  { id: 'fake-t3', from: 'Martín <martin@example.test>', subject: 'Asado el sábado', text: '¿Venís el sábado? Confirmame así compro.' },
  // Una invitación de calendario (entra en la división Calendario).
  {
    id: 'fake-t4',
    from: 'Lucía Gómez <lucia@example.test>',
    subject: 'Invitación: Revisión del contrato',
    text: 'Te invito a revisar el contrato juntos. Aceptá o rechazá desde tu calendario.',
    attachments: [{ part: '1', name: 'invite.ics', type: 'text/calendar', size: 1_240 }],
  },
  // Otro hilo de la misma persona, con firma (perfiles y teléfono): el panel de la persona (lib/inbox/email-person.ts).
  {
    id: 'fake-t5',
    from: 'Lucía Gómez <lucia@example.test>',
    subject: 'Presupuesto de la mudanza',
    text: 'Te paso el presupuesto que hablamos. Cualquier duda me escribís.\n\n--\nLucía Gómez · Estudio Gómez\n+1 202 555 0199\nlinkedin.com/in/lucia-gomez-demo\nhttps://calendly.com/lucia-gomez-demo/30min',
  },
];

/**
 * La cuenta de prueba, después de la primera vez: el banco (una lista) sigue escribiendo después de la baja. Si se
 * pidió la baja de su aviso llega otro, y si además se lo bloqueó, uno más (que tiene que quedar en Hecho). Sirve para
 * probar "sigue escribiendo" y Bloquear (lib/inbox/subscriptions.ts) sin una cuenta real.
 */
async function syncFakeFollowUps(account: AccountRow): Promise<number> {
  const rows = (await getDb()
    .prepare("SELECT m.external_id, m.meta FROM inbox_messages m JOIN inbox_threads t ON t.id = m.thread_id WHERE t.account_id = ? AND t.external_id = 'fake-t2'")
    .all(account.id)) as Array<{ external_id: string; meta: string | null }>;
  const has = (id: string) => rows.some((r) => r.external_id === id);
  const unsubAt = unsubOfMeta(rows.find((r) => r.external_id === 'fake-t2-m1')?.meta)?.at;
  if (!unsubAt) return 0;
  const bank = FAKE_THREADS.find((t) => t.id === 'fake-t2')!;
  let next = '';
  if (!has('fake-t2-m2')) next = 'fake-t2-m2';
  else if (!has('fake-t2-m3')) {
    const { isSenderBlocked } = await import('./subscriptions');
    if (await isSenderBlocked(account.owner_id, splitAddress(bank.from).email)) next = 'fake-t2-m3';
  }
  if (!next) return 0;
  const text = next === 'fake-t2-m2' ? 'Tenemos nuevas promociones para vos.' : 'Última oportunidad: promociones de fin de mes.';
  await applyGmailThread(account, bank.id, [
    { id: next, threadId: bank.id, labelIds: ['INBOX', 'UNREAD'], subject: 'Promociones', from: bank.from, to: account.address, cc: '', messageId: `<${next}@example.test>`, inReplyTo: '', references: '', snippet: text, text, html: '', internalDate: new Date(Math.max(Date.now(), Date.parse(unsubAt) + (next === 'fake-t2-m2' ? 1000 : 2000))).toISOString(), ...(bank.listUnsubscribe ? { unsub: parseListUnsubscribe(...bank.listUnsubscribe) ?? undefined } : {}) },
  ]);
  return 1;
}

/**
 * La cuenta de prueba con la respuesta de ausencia prendida (lib/inbox/away.ts): después de guardarla llegan dos
 * correos, uno de una persona (que recibe la respuesta) y uno automático de una dirección no-reply (que no). Sirve para
 * probar la respuesta sin una cuenta real.
 */
async function syncFakeAway(account: AccountRow): Promise<number> {
  if (account.away_on !== 1 || !account.away_since) return 0;
  const have = (await getDb()
    .prepare("SELECT external_id FROM inbox_threads WHERE account_id = ? AND external_id IN ('fake-away-1', 'fake-away-2')")
    .all(account.id)) as Array<{ external_id: string }>;
  const at = new Date(Math.max(Date.now(), Date.parse(account.away_since) + 1000)).toISOString();
  const mails = [
    { id: 'fake-away-1', from: 'Sofía Ruiz <sofia@example.test>', subject: 'Reunión del jueves', text: '¿Podemos pasar la reunión al jueves a la tarde?', auto: false },
    { id: 'fake-away-2', from: 'Avisos <no-reply@tienda.example.test>', subject: 'Tu pedido salió', text: 'Tu pedido está en camino.', auto: true },
  ].filter((m) => !have.some((h) => h.external_id === m.id));
  for (const m of mails) {
    await applyGmailThread(account, m.id, [
      { id: `${m.id}-m1`, threadId: m.id, labelIds: ['INBOX', 'UNREAD'], subject: m.subject, from: m.from, to: account.address, cc: '', messageId: `<${m.id}@example.test>`, inReplyTo: '', references: '', snippet: m.text, text: m.text, html: '', internalDate: at, ...(m.auto ? { auto: true } : {}) },
    ]);
  }
  return mails.length;
}

/** Hilos falsos de la cuenta de prueba (una vez; después, solo lo de syncFakeFollowUps y syncFakeAway). */
async function syncFake(account: AccountRow): Promise<number> {
  if (account.sync_cursor) return (await syncFakeFollowUps(account)) + (await syncFakeAway(account));
  let n = 0;
  for (const [i, t] of FAKE_THREADS.entries()) {
    const at = new Date(Date.now() - (i + 1) * 3600_000).toISOString();
    await applyGmailThread(account, t.id, [
      { id: `${t.id}-m1`, threadId: t.id, labelIds: ['INBOX', 'UNREAD'], subject: t.subject, from: t.from, to: account.address, cc: '', messageId: `<${t.id}@example.test>`, inReplyTo: '', references: '', snippet: t.text, text: t.text, html: t.html ?? '', internalDate: at, ...(t.attachments ? { attachments: t.attachments } : {}), ...(t.listUnsubscribe ? { unsub: parseListUnsubscribe(...t.listUnsubscribe) ?? undefined } : {}) },
    ]);
    n++;
  }
  await setAccountState(account.id, { sync_cursor: 'fake', last_sync_at: nowIso() });
  return n;
}

/**
 * Lee los alias "Enviar como" de la cuenta en Gmail (los verificados y la dirección principal) y los guarda
 * (lib/inbox/send-as.ts). Alcanza con el permiso de lectura que ya se pide al conectar.
 */
export async function refreshSendAs(account: AccountRow, token: string, now = new Date()): Promise<void> {
  const res = await gmail<{ sendAs?: Array<{ sendAsEmail?: string; displayName?: string; isPrimary?: boolean; verificationStatus?: string }> }>(token, '/settings/sendAs');
  const list: SendAsAddress[] = (res.sendAs ?? [])
    .filter((a) => a.isPrimary || !a.verificationStatus || a.verificationStatus === 'accepted')
    .map((a) => ({ email: String(a.sendAsEmail ?? ''), name: String(a.displayName ?? '') }));
  const raw = serializeSendAs(account.address, list, now.toISOString());
  await getDb().prepare('UPDATE inbox_accounts SET send_as = ? WHERE id = ?').run(raw, account.id);
  account.send_as = raw;
}

/**
 * Sincroniza una cuenta: la primera vez trae los hilos de la bandeja (últimos
 * 60 días, hasta 80); después, solo lo que cambió desde el último historyId.
 * Devuelve cuántos hilos tocó.
 */
export async function syncGmail(account: AccountRow, opts: { maxThreads?: number } = {}): Promise<number> {
  if (account.kind !== 'gmail' || account.status === 'disconnected') return 0;
  if (account.provider === 'fake') return syncFake(account);
  const token = await accessToken(account);
  // Una vez por día, los alias "Enviar como" (pudo sumar o sacar alguno en Gmail). Mejor esfuerzo.
  if (sendAsStale(account.send_as)) await refreshSendAs(account, token).catch(() => null);
  const max = opts.maxThreads ?? 80;
  let ids: string[] = [];
  let historyId = '';
  try {
    if (account.sync_cursor) {
      const params = new URLSearchParams({ startHistoryId: account.sync_cursor, maxResults: '200' });
      for (const t of ['messageAdded', 'labelAdded', 'labelRemoved']) params.append('historyTypes', t);
      const h = await gmail<{ history?: Array<{ messages?: Array<{ threadId: string }> }>; historyId?: string }>(token, `/history?${params.toString()}`);
      ids = [...new Set((h.history ?? []).flatMap((x) => (x.messages ?? []).map((m) => m.threadId)))];
      historyId = String(h.historyId ?? account.sync_cursor);
    }
  } catch (err) {
    // historyId vencido (404): se rehace la carga inicial.
    if (!(err instanceof GmailHttpError && err.status === 404)) throw err;
    account.sync_cursor = '';
  }
  if (!account.sync_cursor) {
    const profile = await gmail<{ historyId?: string }>(token, '/profile');
    historyId = String(profile.historyId ?? '');
    const list = await gmail<{ threads?: Array<{ id: string }> }>(token, `/threads?${new URLSearchParams({ q: 'in:inbox newer_than:60d', maxResults: String(max) }).toString()}`);
    ids = (list.threads ?? []).map((t) => t.id);
  }
  let n = 0;
  for (const id of ids.slice(0, max)) {
    try {
      const t = await gmail<GmailThreadRes>(token, `/threads/${encodeURIComponent(id)}?format=full`);
      await applyGmailThread(account, id, (t.messages ?? []).map(parseGmailMessage), { initial: !account.sync_cursor });
      n++;
    } catch {
      // Un hilo borrado entre el listado y la lectura: se sigue.
    }
  }
  await setAccountState(account.id, { sync_cursor: historyId, last_sync_at: nowIso(), status: 'connected', error: '' });
  account.sync_cursor = historyId;
  return n;
}

/** Hilos de la cuenta falsa para probar la importación de todo el correo (INBOX_FAKE_HISTORY=1): 3 páginas de 5. */
const FAKE_HISTORY_PAGES = 3;
const FAKE_HISTORY_PAGE = 5;

/**
 * Una página de ids de hilos de todo el correo (sin spam, papelera,
 * borradores ni chats), de los más nuevos a los más viejos. `next` es el
 * token de la página que sigue ('' si no hay más); `total`, cuántos hilos
 * dice Gmail que tiene la cuenta (solo en la primera página).
 */
export async function listGmailThreadPage(account: AccountRow, pageToken = '', size = 100): Promise<{ ids: string[]; next: string; total: number }> {
  if (account.provider === 'fake') {
    if (process.env.INBOX_FAKE_HISTORY !== '1') return { ids: [], next: '', total: 0 };
    const page = Math.max(0, Number(pageToken) || 0);
    const ids = Array.from({ length: FAKE_HISTORY_PAGE }, (_, i) => `fake-old-${page * FAKE_HISTORY_PAGE + i}`);
    return { ids, next: page + 1 < FAKE_HISTORY_PAGES ? String(page + 1) : '', total: FAKE_HISTORY_PAGES * FAKE_HISTORY_PAGE };
  }
  const token = await accessToken(account);
  const params = new URLSearchParams({ q: '-in:draft -in:chats', maxResults: String(Math.min(Math.max(size, 1), 500)) });
  if (pageToken) params.set('pageToken', pageToken);
  const list = await gmail<{ threads?: Array<{ id: string }>; nextPageToken?: string }>(token, `/threads?${params.toString()}`);
  let total = 0;
  if (!pageToken) total = Number((await gmail<{ threadsTotal?: number }>(token, '/profile').catch(() => ({ threadsTotal: 0 }))).threadsTotal ?? 0) || 0;
  return { ids: (list.threads ?? []).map((t) => t.id), next: String(list.nextPageToken ?? ''), total };
}

/**
 * Trae un hilo entero y lo guarda como historial: sin avisos, con leído o no
 * leído y bandeja o Hecho como está en Gmail. Importarlo dos veces no
 * duplica nada. Devuelve cuántos mensajes tiene (0 si el hilo ya no existe).
 */
export async function importGmailThread(account: AccountRow, id: string): Promise<number> {
  if (account.provider === 'fake') {
    const n = Number(id.replace(/\D/g, '')) || 0;
    const at = new Date(Date.UTC(2025, 0, 1) - n * 86_400_000).toISOString();
    await applyGmailThread(
      account,
      id,
      [{ id: `${id}-m1`, threadId: id, labelIds: [], subject: `Correo viejo ${n + 1}`, from: `Contacto ${n + 1} <viejo${n + 1}@example.test>`, to: account.address, cc: '', messageId: `<${id}@example.test>`, inReplyTo: '', references: '', snippet: '', text: `Texto del correo viejo ${n + 1}`, html: '', internalDate: at }],
      { initial: true },
    );
    return 1;
  }
  const token = await accessToken(account);
  let t: GmailThreadRes;
  try {
    t = await gmail<GmailThreadRes>(token, `/threads/${encodeURIComponent(id)}?format=full`);
  } catch (err) {
    // Borrado entre el listado y la lectura: se sigue con el próximo.
    if (err instanceof GmailHttpError && err.status === 404) return 0;
    throw err;
  }
  const messages = (t.messages ?? []).map(parseGmailMessage);
  await applyGmailThread(account, id, messages, { initial: true });
  return messages.length;
}

/** ¿El error es de Gmail pidiendo ir más despacio (límite de uso)? La importación espera y sigue. */
export function isGmailRateLimit(err: unknown): boolean {
  return err instanceof GmailHttpError && (err.status === 429 || err.status === 403);
}

/** Refleja en Gmail una acción de Inbox (mejor esfuerzo: si falla, queda el cambio local). */
export async function pushGmailLabels(account: AccountRow, threadExternalId: string, change: { add?: string[]; remove?: string[] }): Promise<void> {
  if (account.provider !== 'google' || account.status !== 'connected') return;
  const token = await accessToken(account);
  await gmail(token, `/threads/${encodeURIComponent(threadExternalId)}/modify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ addLabelIds: change.add ?? [], removeLabelIds: change.remove ?? [] }),
  }).catch(() => null);
}

/** Lo que la cuenta falsa mandó a la papelera o al spam y sacó de ahí (tests). */
const fakeBins: Array<{ threadId: string; bin: EmailBin; back: boolean; toInbox: boolean }> = ((globalThis as unknown as { __inboxGmailFakeBins?: typeof fakeBins }).__inboxGmailFakeBins ??= []);

export function fakeGmailBins(): ReadonlyArray<(typeof fakeBins)[number]> {
  return fakeBins;
}

/**
 * Papelera o spam en Gmail (lib/inbox/email-bin.ts): trash/untrash del hilo, o la etiqueta SPAM sin la bandeja.
 * Volver de ahí lo pone en la bandeja con `toInbox` (si no, queda archivado, como estaba en Hecho).
 */
export async function binGmailThread(account: AccountRow, threadExternalId: string, bin: EmailBin, opts: { back: boolean; toInbox?: boolean }): Promise<void> {
  if (account.provider === 'fake') {
    fakeBins.push({ threadId: threadExternalId, bin, back: opts.back, toInbox: !!opts.toInbox });
    return;
  }
  if (account.provider !== 'google' || account.status !== 'connected') return;
  const token = await accessToken(account);
  const path = `/threads/${encodeURIComponent(threadExternalId)}`;
  const modify = (add: string[], remove: string[]) =>
    gmail(token, `${path}/modify`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ addLabelIds: add, removeLabelIds: remove }) });
  if (bin === 'trash') {
    await gmail(token, `${path}/${opts.back ? 'untrash' : 'trash'}`, { method: 'POST' });
    if (opts.back && opts.toInbox) await modify(['INBOX'], []);
    return;
  }
  if (opts.back) await modify(opts.toInbox ? ['INBOX'] : [], ['SPAM']);
  else await modify(['SPAM'], ['INBOX']);
}

const fakeSent: Array<{ autoReply?: boolean; from?: string; to: string; cc?: string; bcc?: string; subject: string; text: string; html?: string; attachments?: Array<{ filename: string; mimetype: string; size: number }>; inline?: Array<{ cid: string; filename: string; mimetype: string; size: number }> }> = ((globalThis as unknown as { __inboxGmailFake?: typeof fakeSent }).__inboxGmailFake ??= []);

/** Envíos de la cuenta falsa (tests). */
export function fakeGmailSent(): ReadonlyArray<(typeof fakeSent)[number]> {
  return fakeSent;
}

/** Responde en el hilo (a quien escribió último; si el último fui yo, a los mismos destinatarios). */
/** Un archivo subido para mandar con un correo (por /api/inbox/upload o directo al storage, como los programados). */
export interface EmailUpload {
  url: string;
  name: string;
  type: string;
}


/**
 * Los archivos a adjuntar, leídos del storage de la dueña. Solo archivos de /api/files (lo que devuelven las subidas
 * de ahora, con dueño): una URL vieja (/uploads, Blob público) no se acepta, porque esas no dicen de quién son. Uno
 * ajeno o que ya no está: attachment_gone (410). Más de 17 MB en total: attachments_too_large (413).
 */
/** Un archivo que sale con un correo, ya leído. */
export type OutFile = { filename: string; mimetype: string; data: Buffer };

/**
 * Los archivos de un correo que sale: los ya leídos (un reenvío) y los subidos. Hasta 10 y 17 MB entre todos:
 * attachments_too_many o attachments_too_large.
 */
export async function outgoingFiles(owner: string, files: OutFile[] = [], uploads: EmailUpload[] = []): Promise<OutFile[]> {
  const loaded = uploads.length ? await loadUploads(owner, uploads) : [];
  const all = [...files, ...loaded];
  if (all.length > 10) throw new InboxError('forward_attachments_too_many', 413);
  if (all.reduce((n, f) => n + f.data.length, 0) > EMAIL_SEND_MAX_BYTES) throw new InboxError('attachments_too_large', 413);
  return all;
}

/**
 * Una imagen dentro de un correo que sale va como adjunto en línea: Graph acepta hasta 3 MB en el mismo pedido, y para
 * Gmail también alcanza (una captura de pantalla pesa mucho menos).
 */
export const EMAIL_INLINE_IMAGE_MAX_BYTES = 3 * 1024 * 1024 - 64 * 1024;

/**
 * Las imágenes dentro de un correo que sale (![nombre](/api/files/…), lib/inbox/email-format.ts inlineImagesIn), leídas
 * del storage de la dueña: solo archivos suyos de Inbox, PNG, JPEG, GIF o WebP verificados por sus bytes y de hasta
 * EMAIL_INLINE_IMAGE_MAX_BYTES (si no, inline_image_invalid). Suman al tope de 17 MB con los adjuntos (`used`).
 */
export async function loadInlineImages(owner: string, refs: InlineImageRef[], used = 0): Promise<MimeInlineImage[]> {
  if (!refs.length) return [];
  const { readInboxMedia } = await import('./schedule');
  const { isFileUrlPath } = await import('../files/url');
  const { imageTypeOf } = await import('./email-html');
  const out: MimeInlineImage[] = [];
  let total = used;
  for (const r of refs) {
    if (!isFileUrlPath(r.url)) throw new InboxError('invalid_input', 400);
    const data = await readInboxMedia(r.url, owner).catch((err: unknown) => {
      if (err instanceof InboxError && err.status === 413) throw new InboxError('inline_image_invalid', 413);
      throw new InboxError('attachment_gone', 410);
    });
    const type = imageTypeOf(data);
    if (!type || data.length > EMAIL_INLINE_IMAGE_MAX_BYTES) throw new InboxError('inline_image_invalid', 400);
    total += data.length;
    if (total > EMAIL_SEND_MAX_BYTES) throw new InboxError('attachments_too_large', 413);
    out.push({ cid: r.cid, filename: r.url.slice(r.url.lastIndexOf('/') + 1) || 'image', mimetype: type, data });
  }
  return out;
}

/** Lo que se guarda de las imágenes de un correo enviado, para verlo en el hilo con ellas (el HTML las pide por cid:). */
export function inlineRefs(images: MimeInlineImage[], parts: string[]): GmailAttachmentRef[] {
  return images.flatMap((img, i) => (parts[i] ? [{ part: parts[i], name: img.filename, type: img.mimetype, size: img.data.length, cid: img.cid.toLowerCase() }] : []));
}

/**
 * Después de mandar: el HTML de un correo con imágenes propias queda guardado (el hilo lo muestra con ellas, como uno
 * recibido) y la copia subida de cada imagen se borra (la imagen queda en el correo del proveedor).
 */
export async function afterInlineSend(owner: string, threadId: string, externalId: string, html: string, images: MimeInlineImage[], urls: string[], keepHtml = false): Promise<void> {
  if (!images.length && !keepHtml) return;
  const { storeEmailHtml } = await import('./email-html');
  await storeEmailHtml(owner, threadId, externalId, html).catch(() => null);
  if (!urls.length) return;
  const { deleteOwnedUploads } = await import('../uploads');
  await deleteOwnedUploads({ userId: owner }, urls, { folder: 'inbox' }).catch(() => null);
}

/**
 * El cuerpo de un correo que sale: el texto plano, el HTML (si hace falta: formato, firma, confirmación de lectura o
 * un correo citado) y las imágenes que van adentro (las pegadas en el texto y las del correo citado). Entre adjuntos
 * (`files`) e imágenes, hasta 17 MB: attachments_too_large.
 */
export async function outgoingBody(
  owner: string,
  text: string,
  signature: string,
  forceHtml: boolean,
  files: OutFile[],
  quoted?: QuotedEmail,
): Promise<{ parts: { text: string; html?: string; images: InlineImageRef[] }; inline: MimeInlineImage[] }> {
  const { emailParts, emailPartsQuoted } = await import('./email-format');
  const parts: { text: string; html?: string; images: InlineImageRef[] } = quoted ? emailPartsQuoted(text, signature, quoted) : emailParts(text, signature, forceHtml);
  const used = files.reduce((n, f) => n + f.data.length, 0);
  const own = parts.html ? await loadInlineImages(owner, parts.images, used) : [];
  const inline = [...own, ...(quoted?.inline ?? [])];
  if (used + inline.reduce((n, i) => n + i.data.length, 0) > EMAIL_SEND_MAX_BYTES) throw new InboxError('attachments_too_large', 413);
  return { parts, inline };
}

export async function loadUploads(owner: string, uploads: EmailUpload[]): Promise<Array<{ filename: string; mimetype: string; data: Buffer }>> {
  const { readInboxMedia } = await import('./schedule');
  const { isFileUrlPath } = await import('../files/url');
  if (uploads.some((u) => !isFileUrlPath(u.url))) throw new InboxError('invalid_input', 400);
  const out: Array<{ filename: string; mimetype: string; data: Buffer }> = [];
  let total = 0;
  for (const u of uploads.slice(0, 10)) {
    const data = await readInboxMedia(u.url, owner).catch((err: unknown) => {
      if (err instanceof InboxError && err.status === 413) throw new InboxError('attachments_too_large', 413);
      throw new InboxError('attachment_gone', 410);
    });
    total += data.length;
    if (total > EMAIL_SEND_MAX_BYTES) throw new InboxError('attachments_too_large', 413);
    out.push({ filename: u.name.slice(0, 200) || 'file', mimetype: u.type || 'application/octet-stream', data });
  }
  return out;
}

export async function sendGmailReply(account: AccountRow, thread: ThreadRow, text: string, uploads: EmailUpload[] = [], opts: EmailSendOpts = {}): Promise<string> {
  if (account.status !== 'connected') throw new InboxError('not_connected', 409);
  const last = (await getDb()
    .prepare('SELECT from_me, sender_handle, subject, email_to, email_cc, email_message_id FROM inbox_messages WHERE thread_id = ? ORDER BY sent_at DESC LIMIT 1')
    .get(thread.id)) as { from_me: number; sender_handle: string; subject: string; email_to: string; email_cc: string; email_message_id: string } | undefined;
  // A todos (quien escribió, el resto de Para y Cc) salvo que se pida responder solo a quien escribió.
  // Quien se pasó a copia oculta sale de Para y Cc (lib/inbox/reply-recipients.ts › moveToBcc).
  // Ninguna de mis direcciones (la de la cuenta y sus alias "Enviar como") recibe la respuesta.
  const mine = sendAsAddresses(account);
  const rcpt = moveToBcc(replyRecipients(last ? { fromMe: !!last.from_me, senderHandle: last.sender_handle, emailTo: last.email_to, emailCc: last.email_cc ?? '' } : null, mine.map((a) => a.email).join(', '), opts.replyAll !== false, thread.handle), opts.toBcc);
  if (!rcpt?.to.length) throw new InboxError('invalid_input', 400);
  const subject = last?.subject ? (/^re:/i.test(last.subject) ? last.subject : `Re: ${last.subject}`) : '';
  // Desde un alias "Enviar como" de la cuenta (lib/inbox/send-as.ts); uno que no es de la cuenta no sale.
  const from = resolveFrom(opts.from, mine);
  if (from === null) throw new InboxError('invalid_from', 400);
  return sendGmail(account, { ...(from ? { from } : {}), to: rcpt.to.join(', '), cc: rcpt.cc.join(', '), ...(rcpt.bcc.length ? { bcc: rcpt.bcc.join(', ') } : {}), subject, text, threadId: thread.external_id, inReplyTo: last?.email_message_id ?? '', uploads, receipts: !opts.autoReply && wantsReceipts(account, opts), ...(opts.autoReply ? { autoReply: true } : {}) }, thread);
}

/** Correo nuevo: crea el hilo con lo que devuelve Gmail. */
export async function composeGmail(account: AccountRow, input: EmailComposeInput): Promise<ThreadRow> {
  const { to, cc, bcc } = composeRecipients(input);
  const id = `pending-${Date.now()}`;
  const threadExternal = await sendGmail(account, { to: to.join(', '), cc: cc.join(', '), bcc: bcc.join(', '), subject: input.subject.slice(0, 300), text: input.text, threadId: '', inReplyTo: '', uploads: input.uploads ?? [], files: input.files ?? [], receipts: wantsReceipts(account, input), ...(input.quoted ? { quoted: input.quoted } : {}) }, null, id);
  return (await findThread(account.id, threadExternal))!;
}

/**
 * Para, Cc y Bcc de un correo nuevo: cada dirección una sola vez (Para gana a Cc, Cc a Bcc). Sin nadie en Para:
 * invalid_email. Hasta 100 en total, como un correo de una persona (no un envío masivo).
 */
export function composeRecipients(input: { to: string; cc?: string; bcc?: string }): { to: string[]; cc: string[]; bcc: string[] } {
  const to = parseAddressList(input.to);
  if (!to.length) throw new InboxError('invalid_email', 400);
  const cc = parseAddressList(input.cc ?? '').filter((a) => !to.includes(a));
  const bcc = parseAddressList(input.bcc ?? '').filter((a) => !to.includes(a) && !cc.includes(a));
  if (to.length + cc.length + bcc.length > 100) throw new InboxError('too_many_recipients', 400);
  return { to, cc, bcc };
}

async function sendGmail(
  account: AccountRow,
  input: { from?: SendAsAddress; to: string; cc?: string; bcc?: string; subject: string; text: string; threadId: string; inReplyTo: string; uploads?: EmailUpload[]; files?: OutFile[]; receipts: boolean; quoted?: QuotedEmail; autoReply?: boolean },
  thread: ThreadRow | null,
  localId?: string,
): Promise<string> {
  const files = await outgoingFiles(account.owner_id, input.files, input.uploads);
  // Confirmación de lectura (lib/inbox/read-receipts.ts): prendida para este correo (la opción de la cuenta, o lo que
  // eligió la persona al escribirlo), sale siempre con HTML y lleva el pixel al final. El token se guarda cuando el
  // correo ya salió.
  const receipts = input.receipts ? await import('./read-receipts') : null;
  const openToken = receipts ? receipts.newOpenToken() : '';
  // Formato liviano (negrita, cursiva, links, listas), la firma de la cuenta (lib/inbox/email-format.ts) y, en un
  // reenvío, el original con su HTML. Las imágenes (pegadas en el texto o del original): multipart/related con su
  // Content-ID (el HTML las usa por cid:).
  const { parts, inline } = await outgoingBody(account.owner_id, input.text, account.signature ?? '', !!receipts, files, input.quoted);
  if (receipts && parts.html) parts.html = receipts.withOpenPixel(parts.html, openToken);
  const mime = buildMime({
    from: input.from ? fromHeader(input.from) : account.address,
    to: input.to,
    subject: input.subject,
    text: parts.text,
    ...(parts.html ? { html: parts.html } : {}),
    // Gmail manda a los de Bcc y saca el encabezado del correo que reciben los demás.
    // Una respuesta automática (lib/inbox/away.ts) lo dice (RFC 3834): las otras respuestas automáticas no le contestan.
    ...(input.cc || input.bcc || input.autoReply
      ? { headers: { ...(input.cc ? { Cc: input.cc } : {}), ...(input.bcc ? { Bcc: input.bcc } : {}), ...(input.autoReply ? { 'Auto-Submitted': 'auto-replied', 'X-Auto-Response-Suppress': 'All' } : {}) } }
      : {}),
    ...(input.inReplyTo ? { inReplyTo: input.inReplyTo, references: input.inReplyTo } : {}),
    ...(files.length ? { attachments: files } : {}),
    ...(inline.length ? { inline } : {}),
  });
  let sent: { id: string; threadId: string };
  if (account.provider === 'fake') {
    fakeSent.push({ ...(input.autoReply ? { autoReply: true } : {}), ...(input.from ? { from: input.from.email } : {}), to: input.to, ...(input.cc ? { cc: input.cc } : {}), ...(input.bcc ? { bcc: input.bcc } : {}), subject: input.subject, text: parts.text, ...(parts.html ? { html: parts.html } : {}), ...(files.length ? { attachments: files.map((f) => ({ filename: f.filename, mimetype: f.mimetype, size: f.data.length })) } : {}), ...(inline.length ? { inline: inline.map((i) => ({ cid: i.cid, filename: i.filename, mimetype: i.mimetype, size: i.data.length })) } : {}) });
    sent = { id: `fake-sent-${Date.now()}-${fakeSent.length}`, threadId: input.threadId || `fake-thread-${localId ?? Date.now()}` };
  } else {
    const token = await accessToken(account);
    try {
      sent = await gmailSend(token, mime, input.threadId || null);
    } catch {
      throw new InboxError('send_failed', 502);
    }
  }
  const t =
    thread ??
    (await upsertThread(account, { externalId: sent.threadId, kind: 'email', title: splitAddress(input.to).name, handle: splitAddress(input.to).email }));
  // Los adjuntos van en el mensaje como en uno recibido: las partes "1", "2"... del multipart/mixed (lib/gmail.ts
  // buildMime), así se bajan igual desde Gmail.
  const meta: GmailAttachmentRef[] = files.map((f, i) => ({ part: String(i + 1), name: f.filename, type: f.mimetype, size: f.data.length }));
  // Las imágenes del HTML: partes "1", "2"... del multipart/related, o "0.1", "0.2"... si va dentro del mixed.
  const inlineMeta = inlineRefs(inline, inlinePartIds(inline.length, files.length > 0));
  // ownHtml: guardamos el HTML de este correo mío (con sus imágenes): el hilo lo muestra con formato (lib/inbox/core.ts).
  // También un reenvío con el HTML del original (se ve como lo vio quien lo recibe).
  const ownHtml = inline.length > 0 || !!input.quoted;
  // La copia oculta queda en el mensaje (solo en el nuestro: a los demás no les llega), como en Enviados de Gmail.
  const stored = { ...(meta.length ? { attachments: meta } : {}), ...(inlineMeta.length ? { inline: inlineMeta } : {}), ...(ownHtml ? { ownHtml: true } : {}), ...(input.bcc ? { bcc: input.bcc } : {}), ...(input.autoReply ? { away: true } : {}), ...(input.from ? { from: input.from.email } : {}) };
  // Lo que se guarda es lo que leyó quien lo recibe en texto: sin las marcas y con la firma.
  await addMessage(t, { externalId: sent.id, fromMe: true, subject: input.subject, body: parts.text, emailTo: input.to, emailCc: input.cc ?? '', status: 'sent', ...(Object.keys(stored).length ? { meta: JSON.stringify(stored) } : {}) });
  await afterInlineSend(account.owner_id, t.id, sent.id, parts.html ?? '', inline, parts.images.map((i) => i.url), !!input.quoted);
  if (receipts && parts.html) {
    const row = (await getDb().prepare('SELECT id FROM inbox_messages WHERE thread_id = ? AND external_id = ?').get(t.id, sent.id)) as { id: string } | undefined;
    if (row) await receipts.rememberOpenToken({ owner: account.owner_id, messageId: row.id, token: openToken, sentAt: new Date().toISOString(), senderIp: await receipts.senderIpHash() }).catch(() => null);
  }
  // Ya salió: la copia subida no se guarda (el archivo queda en Gmail).
  if (input.uploads?.length) {
    const { deleteOwnedUploads } = await import('../uploads');
    await deleteOwnedUploads({ userId: account.owner_id }, input.uploads.map((u) => u.url), { folder: 'inbox' }).catch(() => null);
  }
  return sent.threadId;
}

export async function gmailAccounts(owner: string): Promise<AccountRow[]> {
  return (await listAccounts(owner)).filter((a) => a.kind === 'gmail');
}

export { EMAIL_ATTACHMENT_MAX_BYTES, EMAIL_SEND_MAX_BYTES } from './attachments-shared';
import { EMAIL_SEND_MAX_BYTES } from './attachments-shared';

/** El adjunto `index` de un correo guardado, como lo guardó la sincronización (lib/gmail.ts collectBodies). */
export function emailAttachmentOf(meta: string | null | undefined, index: number): GmailAttachmentRef | null {
  if (!meta || !Number.isInteger(index) || index < 0) return null;
  try {
    const list = (JSON.parse(meta) as { attachments?: unknown }).attachments;
    const a = Array.isArray(list) ? (list[index] as Partial<GmailAttachmentRef> | undefined) : undefined;
    if (!a || typeof a.part !== 'string' || typeof a.name !== 'string') return null;
    return { part: a.part, name: a.name, type: typeof a.type === 'string' ? a.type : 'application/octet-stream', size: Number(a.size) || 0, ...(typeof a.cid === 'string' && a.cid ? { cid: a.cid } : {}) };
  } catch {
    return null;
  }
}

/**
 * Lo que se guarda de un correo: los adjuntos y, aparte, las imágenes del HTML sin nombre de archivo. En uno mío, la
 * copia oculta (Cco), que el proveedor solo deja en la copia de quien lo mandó.
 */
type RefSource = Pick<ParsedGmailMessage, 'attachments' | 'inline' | 'bcc' | 'unsub' | 'auto'>;

/** ¿El correo tiene algo para el meta? Adjuntos, imágenes del HTML, la copia oculta (los míos) o la baja de la lista (los recibidos). */
function hasRefs(m: RefSource, mine: boolean): boolean {
  return !!(m.attachments?.length || m.inline?.length || (mine && m.bcc) || (!mine && (m.unsub || m.auto)));
}

function storedRefs(m: RefSource, mine = false): { attachments?: GmailAttachmentRef[]; inline?: GmailAttachmentRef[]; bcc?: string; unsub?: UnsubInfo; auto?: true } {
  return {
    ...(m.attachments?.length ? { attachments: m.attachments } : {}),
    ...(m.inline?.length ? { inline: m.inline } : {}),
    ...(mine && m.bcc ? { bcc: m.bcc.slice(0, 2000) } : {}),
    // La baja de una lista (List-Unsubscribe): solo en los recibidos (lib/inbox/unsubscribe.ts).
    ...(!mine && m.unsub ? { unsub: m.unsub } : {}),
    // Lo mandó una máquina (lib/inbox/away-rules.ts): la respuesta automática de ausencia no le contesta.
    ...(!mine && m.auto ? { auto: true as const } : {}),
  };
}

/** Las imágenes que el HTML de un correo guardado puede usar (cid:): los adjuntos con Content-ID y las de `inline`. */
export function emailCidRefsOf(meta: string | null | undefined): GmailAttachmentRef[] {
  if (!meta) return [];
  try {
    const parsed = JSON.parse(meta) as { attachments?: unknown; inline?: unknown };
    const list = [...(Array.isArray(parsed.attachments) ? parsed.attachments : []), ...(Array.isArray(parsed.inline) ? parsed.inline : [])].slice(0, 40);
    return list.flatMap((a: Partial<GmailAttachmentRef>) =>
      a && typeof a.part === 'string' && typeof a.cid === 'string' && a.cid
        ? [{ part: a.part, name: typeof a.name === 'string' ? a.name : 'image', type: typeof a.type === 'string' ? a.type : '', size: Number(a.size) || 0, cid: a.cid }]
        : [],
    );
  } catch {
    return [];
  }
}

/**
 * Los bytes de las imágenes del HTML de un correo, de una vez: el mensaje se pide a Gmail una sola vez y las partes que
 * vienen aparte, en paralelo. La que falla queda afuera. La cuenta de prueba devuelve el PNG de ejemplo.
 */
export async function emailInlineImages(account: AccountRow, gmailMessageId: string, refs: GmailAttachmentRef[]): Promise<Map<string, Buffer>> {
  const out = new Map<string, Buffer>();
  if (!refs.length) return out;
  if (account.provider === 'fake') {
    if (!inboxFakeAllowed()) return out;
    for (const r of refs) if (r.type === 'image/png') out.set(r.part, FAKE_PNG);
    return out;
  }
  const bytes = await gmailPartsBytes(await accessToken(account), gmailMessageId, refs.map((r) => r.part)).catch(() => new Map<string, Buffer>());
  for (const [part, b] of bytes) out.set(part, b);
  return out;
}

/** Un PNG de 1×1 de verdad: la imagen de ejemplo de la cuenta de prueba (la de la firma del correo del banco). */
const FAKE_PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==', 'base64');

/** El hilo en Gmail, en la cuenta de ese correo (para abrir ahí un adjunto grande). */
export function gmailThreadUrl(account: Pick<AccountRow, 'address'>, threadExternalId: string): string {
  return `https://mail.google.com/mail/u/?authuser=${encodeURIComponent(account.address)}#all/${encodeURIComponent(threadExternalId)}`;
}

/**
 * La invitación de la cuenta de prueba (invite.ics de "Revisión del contrato"): empieza 15 minutos después de cada
 * pedido y dura una hora, así se pisa con el evento de ejemplo del Google Calendar falso (que empieza a los 4
 * minutos); su UID es el de la invitación que ese Google tiene en el calendario principal.
 */
function fakeInviteIcs(address: string): string {
  const stamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const start = new Date(Math.floor(Date.now() / 60_000) * 60_000 + 15 * 60_000);
  return [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//zerosoft//Inbox fake//EN',
    'METHOD:REQUEST',
    'BEGIN:VEVENT',
    `UID:${FAKE_GOOGLE_INVITE_UID}`,
    `DTSTAMP:${stamp(new Date())}`,
    `DTSTART:${stamp(start)}`,
    `DTEND:${stamp(new Date(start.getTime() + 3_600_000))}`,
    'SUMMARY:Revisión del contrato',
    'LOCATION:Oficina\\, piso 3',
    'ORGANIZER;CN=Lucía Gómez:mailto:lucia@example.test',
    'ATTENDEE;CN=Lucía Gómez;PARTSTAT=ACCEPTED:mailto:lucia@example.test',
    `ATTENDEE;PARTSTAT=NEEDS-ACTION;RSVP=TRUE:mailto:${address}`,
    'BEGIN:VALARM',
    'TRIGGER:-PT10M',
    'ACTION:DISPLAY',
    'END:VALARM',
    'END:VEVENT',
    'END:VCALENDAR',
    '',
  ].join('\r\n');
}

/** Los bytes de un adjunto, pedidos a Gmail con la cuenta del correo (la cuenta de prueba devuelve un archivo de ejemplo). */
export async function emailAttachmentBytes(account: AccountRow, gmailMessageId: string, att: GmailAttachmentRef): Promise<Buffer> {
  if (account.provider === 'fake') {
    if (!inboxFakeAllowed()) throw new InboxError('gmail_unavailable', 503);
    if (att.type === 'image/png') return FAKE_PNG;
    if (att.type === 'text/calendar') return Buffer.from(fakeInviteIcs(account.address), 'utf8');
    return Buffer.from(`Archivo de ejemplo: ${att.name}\n`, 'utf8');
  }
  const bytes = await gmailAttachmentBytes(await accessToken(account), gmailMessageId, att.part).catch((err: unknown) => {
    if (err instanceof InboxError) throw err;
    throw new InboxError('attachment_unavailable', 502);
  });
  if (!bytes) throw new InboxError('not_found', 404);
  return bytes;
}
