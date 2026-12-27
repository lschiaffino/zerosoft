/**
 * CRM — reportes de atribución (como Attribution reports de HubSpot). Server-only.
 *
 * Tres conversiones: contactos creados, deals creados y revenue (deals ganados).
 * Cada una reparte su crédito entre los puntos de contacto que la precedieron
 * según un modelo: primer toque, último toque, lineal, en U (40/20/40), en W
 * (30 % al primer toque, a la creación del lead y a la del deal; deals y
 * revenue), de recorrido completo (22,5 % a esos tres y al cierre ganado; solo
 * revenue) o decaimiento temporal (vida media de 7 días).
 *
 * Puntos de contacto: los envíos de formularios del contacto (con sus utm_*,
 * referrer y formulario). Cuando una conversión no tiene ninguno, cuenta un
 * único toque con el origen (`source`) del registro (las opciones del
 * workspace, aunque sean propias), así ningún contacto ni deal queda fuera del total.
 */
import { getDb, type Db } from './db';
import { baseAmountSql } from './crm-currency';
import { scopeAnd, type OwnerScope } from './crm-visibility';
import {
  attribute,
  CREATE_SLACK_MS,
  modelsFor,
  ms,
  parseUtm,
  touchChannel,
  type AttributionDimension,
  type AttributionReport,
  type AttributionType,
  type Conversion,
  type Touch,
} from './crm-attribution-model';

export * from './crm-attribution-model';

const MAX_CONVERSIONS = 5000;

function chunks<T>(xs: T[], n = 400): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < xs.length; i += n) out.push(xs.slice(i, i + n));
  return out;
}

/** Envíos de formularios de estos contactos, como toques, por contacto y en orden. */
async function touchesOf(db: Db, workspaceId: string, contactIds: string[]): Promise<Map<string, Touch[]>> {
  const out = new Map<string, Touch[]>();
  for (const part of chunks([...new Set(contactIds)])) {
    const rows = (await db
      .prepare(
        `SELECT s.contact_id, s.created_at, s.utm, s.referrer, s.page_url, s.form_id, COALESCE(f.name, '') AS form_name
         FROM crm_form_submissions s LEFT JOIN crm_forms f ON f.id = s.form_id
         WHERE s.user_id = ? AND s.contact_id IN (${part.map(() => '?').join(',')})
         ORDER BY s.created_at ASC, s.id ASC`,
      )
      .all(workspaceId, ...part)) as Array<{
      contact_id: string;
      created_at: string;
      utm: string;
      referrer: string;
      page_url: string;
      form_id: string;
      form_name: string;
    }>;
    for (const r of rows) {
      const utm = parseUtm(r.utm);
      const list = out.get(r.contact_id) ?? [];
      list.push({
        at: r.created_at,
        channel: touchChannel(utm, r.referrer, r.page_url),
        campaign: (utm.utm_campaign ?? '').trim().slice(0, 200),
        formId: r.form_id,
        formName: r.form_name,
        tracked: true,
      });
      out.set(r.contact_id, list);
    }
  }
  return out;
}

function upTo(touches: Touch[], at: string, slack = 0): Touch[] {
  const end = ms(at) + slack;
  return touches.filter((t) => ms(t.at) <= end);
}

function fallback(at: string, source: string): Touch {
  return { at, channel: source || 'other', campaign: '', formId: '', formName: '', tracked: false };
}

export interface AttributionInput {
  type: AttributionType;
  dimension: AttributionDimension;
  /** 'YYYY-MM-DD' inclusive. */
  from: string;
  to: string;
  scope?: OwnerScope;
}

export async function attributionReport(workspaceId: string, input: AttributionInput, db: Db = getDb()): Promise<AttributionReport> {
  const { type, dimension, from, to } = input;
  const conversions: Conversion[] = [];
  let truncated = false;

  if (type === 'contact') {
    const sc = scopeAnd('c', input.scope);
    const rows = (await db
      .prepare(
        `SELECT c.id, c.created_at, c.source FROM crm_contacts c
         WHERE c.user_id = ? AND c.created_at >= datetime(?) AND c.created_at <= datetime(?, '23:59:59')${sc.sql}
         ORDER BY c.created_at DESC LIMIT ${MAX_CONVERSIONS + 1}`,
      )
      .all(workspaceId, from, to, ...sc.args)) as Array<{ id: string; created_at: string; source: string }>;
    truncated = rows.length > MAX_CONVERSIONS;
    const list = rows.slice(0, MAX_CONVERSIONS);
    const touches = await touchesOf(db, workspaceId, list.map((r) => r.id));
    for (const r of list) {
      const own = upTo(touches.get(r.id) ?? [], r.created_at, CREATE_SLACK_MS);
      conversions.push({ at: r.created_at, value: 0, touches: own.length ? own : [fallback(r.created_at, r.source)] });
    }
  } else {
    const sc = scopeAnd('d', input.scope);
    const won = type === 'revenue';
    const atCol = won ? 'd.closed_at' : 'd.created_at';
    const rows = (await db
      .prepare(
        `SELECT d.id, ${atCol} AS at, d.created_at, d.source, ${baseAmountSql('d')} AS amount FROM crm_deals d
         ${won ? 'JOIN crm_stages s ON s.id = d.stage_id AND s.is_won = 1' : ''}
         WHERE d.user_id = ? AND ${atCol} >= datetime(?) AND ${atCol} <= datetime(?, '23:59:59')${sc.sql}
         ORDER BY ${atCol} DESC LIMIT ${MAX_CONVERSIONS + 1}`,
      )
      .all(workspaceId, from, to, ...sc.args)) as Array<{ id: string; at: string; created_at: string; source: string; amount: number }>;
    truncated = rows.length > MAX_CONVERSIONS;
    const list = rows.slice(0, MAX_CONVERSIONS);
    // Contactos de cada deal (y su origen, para cuando el deal no tiene el suyo).
    const links = new Map<string, Array<{ id: string; source: string; createdAt: string }>>();
    for (const part of chunks(list.map((r) => r.id))) {
      const lr = (await db
        .prepare(
          `SELECT dc.deal_id, c.id, c.source, c.created_at FROM crm_deal_contacts dc JOIN crm_contacts c ON c.id = dc.contact_id
           WHERE c.user_id = ? AND dc.deal_id IN (${part.map(() => '?').join(',')}) ORDER BY c.created_at ASC`,
        )
        .all(workspaceId, ...part)) as Array<{ deal_id: string; id: string; source: string; created_at: string }>;
      for (const l of lr) links.set(l.deal_id, [...(links.get(l.deal_id) ?? []), { id: l.id, source: l.source, createdAt: l.created_at }]);
    }
    const touches = await touchesOf(db, workspaceId, [...links.values()].flat().map((c) => c.id));
    for (const r of list) {
      const contacts = links.get(r.id) ?? [];
      const own = upTo(
        contacts.flatMap((c) => touches.get(c.id) ?? []).sort((a, b) => ms(a.at) - ms(b.at)),
        r.at,
      );
      const source = r.source || contacts.find((c) => c.source)?.source || '';
      // Hitos: el lead es el contacto más viejo del deal (vienen ordenados por creación).
      const milestones = { lead: contacts[0]?.createdAt, deal: r.created_at, ...(won ? { won: r.at } : {}) };
      conversions.push({ at: r.at, value: Number(r.amount) || 0, touches: own.length ? own : [fallback(r.at, source)], milestones });
    }
  }

  const models = modelsFor(type);
  return {
    type,
    dimension,
    conversions: conversions.length,
    tracked: conversions.filter((c) => c.touches.some((t) => t.tracked)).length,
    totalValue: conversions.reduce((a, c) => a + c.value, 0),
    rows: attribute(conversions, dimension, models),
    models,
    truncated,
  };
}
