/**
 * El asistente y las cuentas de Inbox: a "¿anda el sync de archivado?" tiene que mirar las cuentas de la persona
 * (inbox_accounts) y saber que el archivado con WhatsApp va en los dos sentidos (find_features), en vez de buscar en
 * las conexiones del workspace y anotar un pedido para algo que ya existe. Datos inventados.
 */
import { describe, expect, it } from 'vitest';
import { getDb } from '@/lib/db';
import { createAccount } from '@/lib/inbox/core';
import { findFeatures } from '@/lib/assistant/knowledge';
import { PRODUCT_KNOWLEDGE_GUIDANCE } from '@/lib/assistant/engine';
import { inboxAccountsStatus } from '@/lib/assistant/tools-inbox-accounts';
import { ALL_TOOLS } from '@/lib/assistant/tools';
import type { SessionUser } from '@/lib/session';
import { makeUser } from './helpers';

const owner = { id: 'ia-owner', email: 'ia-owner@example.com', name: 'Ia', role: 'owner', apps: '*' } as unknown as SessionUser;

describe('asistente: cuentas de Inbox y archivado con WhatsApp', () => {
  for (const [locale, q] of [
    ['es', 'sync de archive en inbox'],
    ['es', 'lo que archivo en el teléfono aparece archivado en inbox'],
    ['en', 'archive sync whatsapp'],
    ['pt', 'arquivar sincronizar celular'],
  ] as const) {
    it(`find_features "${q}" encuentra el archivado sincronizado`, async () => {
      const hits = await findFeatures(owner, locale, q);
      const hit = hits.slice(0, 3).find((h) => h.href.includes('/app/inbox/settings') && /archiv|arquiv/i.test(h.title));
      expect(hit, JSON.stringify(hits.slice(0, 3).map((h) => h.title))).toBeTruthy();
      expect(hit?.about ?? '').toMatch(/WhatsApp/);
    });
  }

  it('las instrucciones mandan a inbox_accounts y a no anotar pedidos de lo que ya existe', () => {
    const all = Array.isArray(PRODUCT_KNOWLEDGE_GUIDANCE) ? PRODUCT_KNOWLEDGE_GUIDANCE.join(' ') : String(PRODUCT_KNOWLEDGE_GUIDANCE);
    expect(all).toContain('inbox_accounts');
    expect(ALL_TOOLS.some((t) => t.name === 'inbox_accounts')).toBe(true);
  });

  it('inbox_accounts: solo las cuentas de la persona, el estado del archivado y el número por sus 4 últimos dígitos', async () => {
    const me = await makeUser('ia-me');
    const other = await makeUser('ia-other');
    const ok = await createAccount(me.id, { kind: 'whatsapp', provider: 'fake', label: 'Personal', address: '5491100007832' });
    const broken = await createAccount(me.id, { kind: 'whatsapp', provider: 'fake', label: 'Trabajo', address: '5491100001234' });
    await createAccount(other.id, { kind: 'whatsapp', provider: 'fake', label: 'De otro', address: '5491100009999' });
    const db = getDb();
    await db.prepare("UPDATE inbox_accounts SET status = 'connected' WHERE id IN (?, ?)").run(ok.id, broken.id);
    await db.prepare("UPDATE inbox_accounts SET archive_health = 'missing_key' WHERE id = ?").run(broken.id);

    const out = await inboxAccountsStatus(me.id);
    const text = JSON.stringify(out);
    expect(text).not.toContain('De otro');
    expect(text).not.toContain('5491100007832');
    const byLabel = Object.fromEntries(out.accounts.map((a) => [a.label, a as Record<string, unknown>]));
    expect(byLabel.Personal.numberEndsIn).toBe('7832');
    expect((byLabel.Personal.archiveSync as { state: string }).state).toBe('ok');
    expect(byLabel.Trabajo.archiveSync).toMatchObject({ state: 'broken', code: 'missing_key' });
  });
});
