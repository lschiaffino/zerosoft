/**
 * CRM, dirección BCC: fechas de los reenvíos en inglés, español y portugués
 * (lib/crm-bcc-parse.ts), las líneas "On … wrote:" / "El … escribió:" /
 * "Em … escreveu:" y la purga de crm_bcc_received (lib/crm-bcc.ts).
 */
import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { dbNow } from '@/lib/crm-email';
import { CRM_BCC_RECEIVED_KEEP_DAYS, pruneBccReceived } from '@/lib/crm-bcc';
import { parseAttribution, parseForwardDate, parseForwarded } from '@/lib/crm-bcc-parse';

const iso = (d: Date | null) => d?.toISOString() ?? null;

describe('parseForwardDate', () => {
  it('español: Outlook, Gmail y Apple Mail', () => {
    expect(iso(parseForwardDate('lunes, 7 de diciembre de 2026 10:00'))).toBe('2026-12-07T10:00:00.000Z');
    expect(iso(parseForwardDate('lun, 7 dic 2026 a las 10:05'))).toBe('2026-12-07T10:05:00.000Z');
    expect(iso(parseForwardDate('mar., 8 de sept. de 2026, 3:30 p. m.'))).toBe('2026-09-08T15:30:00.000Z');
    expect(iso(parseForwardDate('7 de diciembre de 2026, 10:00:00 GMT-3'))).toBe('2026-12-07T13:00:00.000Z');
    expect(iso(parseForwardDate('miércoles, 2 de marzo de 2026 9:00'))).toBe('2026-03-02T09:00:00.000Z');
  });

  it('portugués: Outlook, Gmail y Apple Mail', () => {
    expect(iso(parseForwardDate('segunda-feira, 7 de dezembro de 2026 10:00'))).toBe('2026-12-07T10:00:00.000Z');
    expect(iso(parseForwardDate('seg., 7 de dez. de 2026 às 10:00'))).toBe('2026-12-07T10:00:00.000Z');
    expect(iso(parseForwardDate('7 de março de 2026 10:00:00 BRT'))).toBe('2026-03-07T13:00:00.000Z');
    expect(iso(parseForwardDate('qui, 10 out 2026 12:00 AM'))).toBe('2026-10-10T00:00:00.000Z');
  });

  it('desfases numéricos', () => {
    expect(iso(parseForwardDate('7 dic 2026 10:00 -0300'))).toBe('2026-12-07T13:00:00.000Z');
    expect(iso(parseForwardDate('7 dic 2026 10:00 +05:30'))).toBe('2026-12-07T04:30:00.000Z');
  });

  it('inglés con zona (Date.parse)', () => {
    expect(iso(parseForwardDate('Thu, 10 Dec 2026 10:00:00 -0300'))).toBe('2026-12-10T13:00:00.000Z');
    expect(iso(parseForwardDate('December 7, 2026 at 10:00:00 AM GMT-3'))).toBe('2026-12-07T13:00:00.000Z');
    expect(parseForwardDate('Mon, Dec 7, 2026 at 10:00 AM')?.getUTCFullYear()).toBe(2026);
  });

  it('numérica: día primero solo con claves en español o portugués', () => {
    expect(iso(parseForwardDate('10/12/2026 10:00', { dayFirst: true }))).toBe('2026-12-10T10:00:00.000Z');
    expect(parseForwardDate('10/12/2026 10:00', { dayFirst: false })?.getUTCMonth()).toBe(9);
  });

  it('lo que no es una fecha da null', () => {
    expect(parseForwardDate('')).toBeNull();
    expect(parseForwardDate('mañana a la tarde')).toBeNull();
    expect(parseForwardDate('31 de febrero de 2026')).toBeNull();
    expect(parseForwardDate('10 de diciembre')).toBeNull();
  });
});

describe('cabeceras de reenvío con fecha', () => {
  it('Outlook en español con "Enviado el:"', () => {
    const text = ['________________________________', 'De: Casey <casey@customer.test>', 'Enviado el: martes, 8 de diciembre de 2026 9:15', 'Para: owner@acme.test', 'Asunto: Propuesta', '', 'Hola'].join('\n');
    const f = parseForwarded(text)!;
    expect(f.subject).toBe('Propuesta');
    expect(f.to.map((a) => a.email)).toEqual(['owner@acme.test']);
    expect(iso(f.date)).toBe('2026-12-08T09:15:00.000Z');
    expect(f.body).toBe('Hola');
  });

  it('Outlook en portugués con "Enviado em:" y fecha numérica', () => {
    const text = ['De: Casey <casey@customer.test>', 'Enviado em: 08/12/2026 09:15', 'Para: owner@acme.test', 'Assunto: Pedido', '', 'Olá'].join('\n');
    expect(iso(parseForwarded(text)!.date)).toBe('2026-12-08T09:15:00.000Z');
  });

  it('Gmail en español ("Mensaje reenviado", "Date:" con fecha en español)', () => {
    const text = ['---------- Mensaje reenviado ---------', 'De: Casey <casey@customer.test>', 'Date: lun, 7 dic 2026 a las 10:00', 'Subject: Precio', 'To: <owner@acme.test>', '', '¿Cuánto sale?'].join('\n');
    expect(iso(parseForwarded(text)!.date)).toBe('2026-12-07T10:00:00.000Z');
  });

  it('Apple Mail en portugués ("Data:")', () => {
    const text = ['Início da mensagem encaminhada:', '', 'De: Casey <casey@customer.test>', 'Assunto: Pedido', 'Data: 7 de dezembro de 2026 10:00:00 BRT', 'Para: owner@acme.test', '', 'Olá'].join('\n');
    expect(iso(parseForwarded(text)!.date)).toBe('2026-12-07T13:00:00.000Z');
  });
});

describe('líneas "escribió" / "escreveu" / "wrote"', () => {
  it('parseAttribution en los tres idiomas', () => {
    const es = parseAttribution('El lun, 7 dic 2026 a las 10:00, Casey Sample <casey@customer.test> escribió:')!;
    expect(es.from).toEqual({ email: 'casey@customer.test', name: 'Casey Sample' });
    expect(iso(es.date)).toBe('2026-12-07T10:00:00.000Z');
    const pt = parseAttribution('Em seg., 7 de dez. de 2026 às 10:00, Casey <casey@customer.test> escreveu:')!;
    expect(iso(pt.date)).toBe('2026-12-07T10:00:00.000Z');
    const en = parseAttribution('On Mon, Dec 7, 2026 at 10:00 AM Casey <casey@customer.test> wrote:')!;
    expect(en.from.email).toBe('casey@customer.test');
    expect(en.date?.getUTCFullYear()).toBe(2026);
    expect(parseAttribution('On Monday we meet.')).toBeNull();
    expect(parseAttribution('El lunes Casey escribió:')).toBeNull();
  });

  it('sin cabecera: el email citado con "> " se lee como reenvío (también con la línea partida en dos)', () => {
    const text = ['Para el CRM', '', 'El lun, 7 dic 2026 a las 10:00, Casey <', 'casey@customer.test> escribió:', '> ¿Tienen plan anual?', '> Gracias'].join('\n');
    const f = parseForwarded(text)!;
    expect(f.from.email).toBe('casey@customer.test');
    expect(iso(f.date)).toBe('2026-12-07T10:00:00.000Z');
    expect(f.body).toBe('¿Tienen plan anual?\nGracias');
    expect(parseForwarded('El lun, 7 dic 2026 a las 10:00, Casey <casey@customer.test> escribió:\n\nnada citado')).toBeNull();
  });
});

describe('purga de crm_bcc_received', () => {
  it('borra los ids de más de 30 días y deja los nuevos', async () => {
    const db = getDb();
    const now = new Date('2026-12-12T00:00:00Z');
    const old = `prune-old-${crypto.randomUUID()}`;
    const fresh = `prune-new-${crypto.randomUUID()}`;
    const ins = db.prepare('INSERT INTO crm_bcc_received (email_id, created_at) VALUES (?, ?)');
    await ins.run(old, dbNow(new Date(now.getTime() - (CRM_BCC_RECEIVED_KEEP_DAYS + 1) * 86_400_000)));
    await ins.run(fresh, dbNow(new Date(now.getTime() - 86_400_000)));
    expect(await pruneBccReceived(now)).toBeGreaterThanOrEqual(1);
    const left = (await db.prepare('SELECT email_id FROM crm_bcc_received WHERE email_id IN (?, ?)').all(old, fresh)) as Array<{ email_id: string }>;
    expect(left.map((r) => r.email_id)).toEqual([fresh]);
    // Otra corrida no borra nada más de lo nuevo.
    await pruneBccReceived(now);
    expect(await db.prepare('SELECT 1 FROM crm_bcc_received WHERE email_id = ?').get(fresh)).toBeTruthy();
  });
});
