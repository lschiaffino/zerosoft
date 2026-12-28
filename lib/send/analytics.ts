/**
 * Send: números por documento, link, versión y visitante. Server-only. Todo sale de
 * los avisos que mandó el navegador (send_page_stats); nada se estima.
 */
import { csvLine } from '../form-engine';
import { getDb } from '../db';
import { completionPct, LIVE_WINDOW_MS } from './types';

export interface VisitDto {
  id: string;
  linkId: string;
  linkName: string;
  versionId: string;
  versionN: number;
  visitorKey: string;
  email: string | null;
  emailVerified: boolean;
  forwarded: boolean;
  /** Cuándo aceptó el acuerdo de un clic del link antes de esta visita, o null. */
  agreedAt: string | null;
  startedAt: string;
  lastPingAt: string;
  seconds: number;
  pagesSeen: number;
  pageTotal: number;
  completion: number;
  downloads: number;
  device: string;
  os: string;
  browser: string;
  country: string | null;
  city: string | null;
  live: boolean;
  pages: Array<{ page: number; seconds: number }>;
  returning: boolean;
  /** Links tocados en esta visita, en orden. `button`: el texto del botón del link, si fue el botón (page 0). */
  clicks: Array<{ url: string | null; toPage: number | null; page: number; button: string | null; at: string }>;
}

export interface PageStat {
  page: number;
  /** Segundos promedio entre las visitas que llegaron a la página. */
  avgSeconds: number;
  totalSeconds: number;
  visits: number;
  /** % de las visitas que llegaron a esta página. */
  reach: number;
}

export interface VisitorDto {
  key: string;
  email: string | null;
  verified: boolean;
  forwarded: boolean;
  /** La primera vez que aceptó el acuerdo de un clic, o null. */
  agreedAt: string | null;
  visits: number;
  seconds: number;
  bestCompletion: number;
  lastSeenAt: string;
  downloads: number;
  contactId: string | null;
}

export interface VersionStat {
  versionId: string;
  n: number;
  visits: number;
  avgCompletion: number;
  avgSeconds: number;
}

export interface DocumentAnalytics {
  totals: { visits: number; visitors: number; seconds: number; avgSeconds: number; avgCompletion: number; downloads: number; live: number };
  pages: PageStat[];
  /** Versión de `pages`. */
  pagesVersionN: number;
  visits: VisitDto[];
  visitors: VisitorDto[];
  versions: VersionStat[];
  /** Sin acceso por la lista (`denied`) o con el link deshabilitado o vencido. */
  denied: Array<{ email: string | null; at: string; linkName: string; reason: 'denied' | 'disabled' | 'expired' }>;
  /** Links del documento y botón del link que se tocaron, con cuántas veces y cuántas personas. */
  linkClicks: Array<{ url: string | null; toPage: number | null; page: number; button: string | null; clicks: number; people: number }>;
}

interface VisitRow {
  id: string;
  link_id: string;
  link_name: string | null;
  version_id: string;
  version_n: number;
  visitor_id: string | null;
  session_id: string;
  email: string | null;
  email_verified: number;
  forwarded: number;
  agreed_at: string | null;
  started_at: string;
  last_ping_at: string;
  seconds: number;
  pages_seen: number;
  page_total: number;
  downloads: number;
  device: string;
  os: string;
  browser: string;
  country: string | null;
  city: string | null;
  contact_id: string | null;
}

const VISIT_LIMIT = 500;

export async function documentAnalytics(documentId: string, opts: { versionId?: string; linkId?: string } = {}): Promise<DocumentAnalytics> {
  const db = getDb();
  const where = ['s.document_id = ?'];
  const args: string[] = [documentId];
  if (opts.versionId) {
    where.push('s.version_id = ?');
    args.push(opts.versionId);
  }
  if (opts.linkId) {
    where.push('s.link_id = ?');
    args.push(opts.linkId);
  }
  const rows = (await db
    .prepare(
      `SELECT s.*, l.name AS link_name, v.n AS version_n, r.contact_id AS contact_id
       FROM send_visits s
       LEFT JOIN send_links l ON l.id = s.link_id
       LEFT JOIN send_versions v ON v.id = s.version_id
       LEFT JOIN send_visitors r ON r.id = s.visitor_id
       WHERE ${where.join(' AND ')} ORDER BY s.started_at DESC LIMIT ?`,
    )
    .all(...args, VISIT_LIMIT)) as VisitRow[];
  const ids = rows.map((r) => r.id);
  const byVisit = new Map<string, Array<{ page: number; seconds: number }>>();
  // De a 100 ids: libsql limita los parámetros por consulta.
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const stats = (await db
      .prepare(`SELECT visit_id, page, seconds FROM send_page_stats WHERE visit_id IN (${chunk.map(() => '?').join(',')}) ORDER BY page`)
      .all(...chunk)) as Array<{ visit_id: string; page: number; seconds: number }>;
    for (const s of stats) {
      const list = byVisit.get(s.visit_id) ?? [];
      list.push({ page: Number(s.page), seconds: Math.round(Number(s.seconds) * 10) / 10 });
      byVisit.set(s.visit_id, list);
    }
  }
  const clickRows = (await db
    .prepare(
      `SELECT email, type, detail, created_at FROM send_events WHERE document_id = ? AND type IN ('link_click', 'button_click')${opts.linkId ? ' AND link_id = ?' : ''} ORDER BY created_at LIMIT 5000`,
    )
    .all(...(opts.linkId ? [documentId, opts.linkId] : [documentId]))) as Array<{ email: string | null; type: string; detail: string; created_at: string }>;
  const clicksByVisit = new Map<string, VisitDto['clicks']>();
  const byUrl = new Map<string, { url: string | null; toPage: number | null; page: number; button: string | null; clicks: number; people: Set<string> }>();
  for (const c of clickRows) {
    let d: { url?: string | null; toPage?: number | null; page?: number; label?: string; visitId?: string | null; versionId?: string | null } = {};
    try {
      d = JSON.parse(c.detail);
    } catch {
      continue;
    }
    if (opts.versionId && d.versionId !== opts.versionId) continue;
    const button = c.type === 'button_click' ? String(d.label ?? '') : null;
    const item = { url: d.url ?? null, toPage: button === null ? (d.toPage ?? null) : null, page: button === null ? Number(d.page ?? 0) : 0, button, at: c.created_at };
    if (d.visitId) clicksByVisit.set(d.visitId, [...(clicksByVisit.get(d.visitId) ?? []), item]);
    const key = button === null ? `${item.url ?? `#${item.toPage}`}|${item.page}` : `button|${button}|${item.url}`;
    const cur = byUrl.get(key) ?? { url: item.url, toPage: item.toPage, page: item.page, button, clicks: 0, people: new Set<string>() };
    cur.clicks++;
    cur.people.add(c.email ?? d.visitId ?? c.created_at);
    byUrl.set(key, cur);
  }
  const liveSince = Date.now() - LIVE_WINDOW_MS;
  const firstOfVisitor = new Map<string, string>();
  for (const r of [...rows].reverse()) {
    const key = r.visitor_id ?? r.session_id;
    if (!firstOfVisitor.has(key)) firstOfVisitor.set(key, r.id);
  }
  const visits: VisitDto[] = rows.map((r) => {
    const key = r.visitor_id ?? r.session_id;
    return {
      id: r.id,
      linkId: r.link_id,
      linkName: r.link_name ?? '',
      versionId: r.version_id,
      versionN: Number(r.version_n ?? 1),
      visitorKey: key,
      email: r.email,
      emailVerified: !!r.email_verified,
      forwarded: !!r.forwarded,
      agreedAt: r.agreed_at ?? null,
      startedAt: r.started_at,
      lastPingAt: r.last_ping_at,
      seconds: Math.round(Number(r.seconds) * 10) / 10,
      pagesSeen: Number(r.pages_seen),
      pageTotal: Number(r.page_total),
      completion: completionPct(Number(r.pages_seen), Number(r.page_total)),
      downloads: Number(r.downloads),
      device: r.device,
      os: r.os,
      browser: r.browser,
      country: r.country,
      city: r.city,
      live: new Date(r.last_ping_at).getTime() >= liveSince,
      pages: byVisit.get(r.id) ?? [],
      returning: firstOfVisitor.get(key) !== r.id,
      clicks: clicksByVisit.get(r.id) ?? [],
    };
  });

  // Por página, de una sola versión: la página 3 de dos archivos distintos no se mezcla.
  const current = (await db.prepare('SELECT current_version_id FROM send_documents WHERE id = ?').get(documentId)) as { current_version_id: string | null } | undefined;
  const pagesVersionId = opts.versionId ?? current?.current_version_id ?? visits[0]?.versionId ?? null;
  const pageVisits = visits.filter((v) => v.versionId === pagesVersionId);
  const pagesVersionN = pageVisits[0]?.versionN ?? (pagesVersionId ? Number(((await db.prepare('SELECT n FROM send_versions WHERE id = ?').get(pagesVersionId)) as { n: number } | undefined)?.n ?? 1) : 1);
  const perPage = new Map<number, { total: number; visits: number }>();
  for (const v of pageVisits) {
    for (const p of v.pages) {
      if (p.seconds < 1) continue;
      const cur = perPage.get(p.page) ?? { total: 0, visits: 0 };
      cur.total += p.seconds;
      cur.visits++;
      perPage.set(p.page, cur);
    }
  }
  const pageTotal = pageVisits.reduce((m, v) => Math.max(m, v.pageTotal), 0);
  const pages: PageStat[] = [];
  for (let page = 1; page <= pageTotal; page++) {
    const s = perPage.get(page);
    pages.push({
      page,
      totalSeconds: Math.round((s?.total ?? 0) * 10) / 10,
      visits: s?.visits ?? 0,
      avgSeconds: s ? Math.round((s.total / s.visits) * 10) / 10 : 0,
      reach: pageVisits.length ? Math.round(((s?.visits ?? 0) / pageVisits.length) * 100) : 0,
    });
  }

  const people = new Map<string, VisitorDto>();
  for (const v of visits) {
    const cur = people.get(v.visitorKey) ?? {
      key: v.visitorKey,
      email: v.email,
      verified: false,
      forwarded: false,
      agreedAt: null,
      visits: 0,
      seconds: 0,
      bestCompletion: 0,
      lastSeenAt: v.lastPingAt,
      downloads: 0,
      contactId: rows.find((r) => r.id === v.id)?.contact_id ?? null,
    };
    cur.verified ||= v.emailVerified;
    cur.forwarded ||= v.forwarded;
    if (v.agreedAt && (!cur.agreedAt || v.agreedAt < cur.agreedAt)) cur.agreedAt = v.agreedAt;
    cur.visits++;
    cur.seconds = Math.round((cur.seconds + v.seconds) * 10) / 10;
    cur.bestCompletion = Math.max(cur.bestCompletion, v.completion);
    cur.downloads += v.downloads;
    if (v.lastPingAt > cur.lastSeenAt) cur.lastSeenAt = v.lastPingAt;
    people.set(v.visitorKey, cur);
  }

  const versionRows = (await db
    .prepare(
      `SELECT v.id, v.n, COUNT(s.id) AS visits, AVG(s.seconds) AS avg_seconds,
         AVG(CASE WHEN s.page_total > 0 THEN MIN(100.0, s.pages_seen * 100.0 / s.page_total) END) AS avg_completion
       FROM send_versions v LEFT JOIN send_visits s ON s.version_id = v.id
       WHERE v.document_id = ? GROUP BY v.id, v.n ORDER BY v.n DESC`,
    )
    .all(documentId)) as Array<{ id: string; n: number; visits: number; avg_seconds: number | null; avg_completion: number | null }>;

  const seconds = visits.reduce((n, v) => n + v.seconds, 0);
  const denied = (await db
    .prepare(
      `SELECT e.email, e.created_at, e.type, e.detail, l.name AS link_name FROM send_events e LEFT JOIN send_links l ON l.id = e.link_id
       WHERE e.document_id = ? AND e.type IN ('denied', 'closed_open')${opts.linkId ? ' AND e.link_id = ?' : ''} ORDER BY e.created_at DESC LIMIT 50`,
    )
    .all(...(opts.linkId ? [documentId, opts.linkId] : [documentId]))) as Array<{ email: string | null; created_at: string; type: string; detail: string; link_name: string | null }>;
  return {
    totals: {
      visits: visits.length,
      visitors: people.size,
      seconds: Math.round(seconds * 10) / 10,
      avgSeconds: visits.length ? Math.round((seconds / visits.length) * 10) / 10 : 0,
      avgCompletion: visits.length ? Math.round(visits.reduce((n, v) => n + v.completion, 0) / visits.length) : 0,
      downloads: visits.reduce((n, v) => n + v.downloads, 0),
      live: new Set(visits.filter((v) => v.live).map((v) => v.visitorKey)).size,
    },
    pages,
    pagesVersionN,
    visits,
    visitors: [...people.values()].sort((a, b) => (a.lastSeenAt < b.lastSeenAt ? 1 : -1)),
    versions: versionRows.map((v) => ({
      versionId: v.id,
      n: Number(v.n),
      visits: Number(v.visits),
      avgCompletion: Math.round(Number(v.avg_completion ?? 0)),
      avgSeconds: Math.round(Number(v.avg_seconds ?? 0) * 10) / 10,
    })),
    denied: denied.map((d) => ({ email: d.email, at: d.created_at, linkName: d.link_name ?? '', reason: d.type === 'denied' ? 'denied' : d.detail === 'expired' ? 'expired' : 'disabled' })),
    linkClicks: [...byUrl.values()].map(({ people, ...rest }) => ({ ...rest, people: people.size })).sort((a, b) => b.clicks - a.clicks),
  };
}

/** Quién está leyendo ahora: lo que mira el panel cada pocos segundos. */
export async function liveReaders(documentId: string): Promise<Array<{ email: string | null; emailVerified: boolean; country: string | null; city: string | null; linkName: string }>> {
  const since = new Date(Date.now() - LIVE_WINDOW_MS).toISOString();
  const rows = (await getDb()
    .prepare(
      `SELECT s.session_id, s.email, s.email_verified, s.country, s.city, l.name AS link_name FROM send_visits s LEFT JOIN send_links l ON l.id = s.link_id
       WHERE s.document_id = ? AND s.last_ping_at >= ? ORDER BY s.last_ping_at DESC LIMIT 50`,
    )
    .all(documentId, since)) as Array<{ session_id: string; email: string | null; email_verified: number; country: string | null; city: string | null; link_name: string | null }>;
  const seen = new Set<string>();
  const out = [];
  for (const r of rows) {
    if (seen.has(r.session_id)) continue;
    seen.add(r.session_id);
    out.push({ email: r.email, emailVerified: !!r.email_verified, country: r.country, city: r.city, linkName: r.link_name ?? '' });
  }
  return out;
}

/** CSV de todas las visitas del documento, con una columna por página. */
export function analyticsCsv(a: DocumentAnalytics): string {
  const pageCount = a.visits.reduce((m, v) => Math.max(m, v.pageTotal), a.pages.length);
  const head = [
    'visit_id',
    'started_at',
    'last_seen_at',
    'link',
    'version',
    'email',
    'email_status',
    'forwarded',
    'returning_visit',
    'device',
    'os',
    'browser',
    'country',
    'city',
    'seconds',
    'pages_seen',
    'pages_total',
    'completion_pct',
    'downloads',
    'agreed_at',
    ...Array.from({ length: pageCount }, (_, i) => `page_${i + 1}_seconds`),
  ];
  const lines = [csvLine(head)];
  for (const v of a.visits) {
    const byPage = new Map(v.pages.map((p) => [p.page, p.seconds]));
    lines.push(
      csvLine([
        v.id,
        v.startedAt,
        v.lastPingAt,
        v.linkName,
        v.versionN,
        v.email ?? '',
        v.email ? (v.emailVerified ? 'verified' : 'unverified') : '',
        v.forwarded ? 'yes' : 'no',
        v.returning ? 'yes' : 'no',
        v.device,
        v.os,
        v.browser,
        v.country ?? '',
        v.city ?? '',
        v.seconds,
        v.pagesSeen,
        v.pageTotal,
        v.completion,
        v.downloads,
        v.agreedAt ?? '',
        ...Array.from({ length: pageCount }, (_, i) => byPage.get(i + 1) ?? 0),
      ]),
    );
  }
  return `${lines.join('\r\n')}\r\n`;
}
