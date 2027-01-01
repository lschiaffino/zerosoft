import { describe, expect, it } from 'vitest';
import { createClient, type Client } from '@libsql/client';
import { getDb } from '@/lib/db';
import { createLink, getBranding, getLinkDefaults, saveBranding, saveLinkDefaults } from '@/lib/send/core';
import type { SendActor } from '@/lib/send/types';
import migration from '@/lib/schema/migration-files/20270101_1415_send_default_watermark';
import { makeUser } from './helpers';

async function setup(label: string) {
  const owner = await makeUser(label);
  const actor: SendActor = { ws: owner.id, person: owner.id, admin: true, email: owner.email ?? '', name: 'Owner' };
  const docId = `sd_${label}_${Math.random().toString(36).slice(2, 8)}`;
  const ts = new Date().toISOString();
  await getDb()
    .prepare("INSERT INTO send_documents (id, workspace_id, owner_id, title, sharing, created_at, updated_at) VALUES (?, ?, ?, ?, 'private', ?, ?)")
    .run(docId, owner.id, owner.id, 'Pitch', ts, ts);
  return { actor, docId };
}

describe('Send: watermark por defecto de la cuenta', () => {
  it('la migración suma la columna apagada y se puede correr dos veces', async () => {
    const client = createClient({ url: ':memory:' });
    await client.execute("CREATE TABLE send_settings (workspace_id TEXT PRIMARY KEY, brand_name TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL)");
    await client.execute("INSERT INTO send_settings (workspace_id, updated_at) VALUES ('w', 'now')");
    await migration.up(client as unknown as Client);
    await migration.up(client as unknown as Client);
    expect((await client.execute("SELECT default_watermark FROM send_settings WHERE workspace_id = 'w'")).rows[0].default_watermark).toBe(0);
  });

  it('apagado de entrada; guardarlo no toca la marca, y guardar la marca no lo toca a él', async () => {
    const { actor } = await setup('wm-save');
    expect(await getLinkDefaults(actor.ws)).toEqual({ watermark: false });
    await saveBranding(actor.ws, { brandName: 'Acme', logoUrl: '', brandColor: '', siteUrl: '' });
    await saveLinkDefaults(actor.ws, { watermark: true });
    expect(await getLinkDefaults(actor.ws)).toEqual({ watermark: true });
    expect((await getBranding(actor.ws)).brandName).toBe('Acme');
    await saveBranding(actor.ws, { brandName: 'Acme 2', logoUrl: '', brandColor: '', siteUrl: '' });
    expect(await getLinkDefaults(actor.ws)).toEqual({ watermark: true });
    // Sin fila de marca también se guarda.
    const other = await setup('wm-fresh');
    await saveLinkDefaults(other.actor.ws, { watermark: true });
    expect(await getLinkDefaults(other.actor.ws)).toEqual({ watermark: true });
    expect((await getBranding(other.actor.ws)).brandName).toBe('');
  });

  it('un link sin decir nada sale con el valor de la cuenta; decirlo manda', async () => {
    const { actor, docId } = await setup('wm-links');
    expect((await createLink(actor, { documentId: docId }, { name: 'Before' })).watermark).toBe(0);
    await saveLinkDefaults(actor.ws, { watermark: true });
    expect((await createLink(actor, { documentId: docId }, { name: 'Default' })).watermark).toBe(1);
    expect((await createLink(actor, { documentId: docId }, { name: 'Off', watermark: false })).watermark).toBe(0);
    // Otro workspace no hereda el valor.
    const other = await setup('wm-other');
    expect((await createLink(other.actor, { documentId: other.docId }, { name: 'Other' })).watermark).toBe(0);
  });
});
