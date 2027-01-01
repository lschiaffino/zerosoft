/**
 * El asistente mira las cuentas de Inbox de la persona: qué tiene conectado (WhatsApp, Gmail, Outlook), si está
 * conectado y si el archivado se sincroniza con WhatsApp en los dos sentidos. Sin esto, a "¿anda el sync de
 * archivado?" buscaba en las conexiones del workspace (que no son las de Inbox), no encontraba nada y anotaba un
 * pedido para algo que ya existe.
 *
 * Inbox es personal: solo las cuentas de quien pregunta, nunca las de otro miembro. No sale el número ni el correo
 * entero (los últimos 4 dígitos alcanzan para que la persona reconozca su línea), ni tokens, ni datos de chats.
 */
import { z } from 'zod';
import { getDb } from '../db';
import { listAccounts } from '../inbox/core';
import { delegatedIdentity } from '../mcp/identity';
import { readTool, type AssistantTool } from './registry';

/** Proveedores de WhatsApp que sincronizan el archivado con el teléfono (lib/wa-archive-health.ts). */
const ARCHIVE_SYNC_PROVIDERS = new Set(['managed', 'fake']);

/** Qué quiere decir cada código del chequeo de cada hora, para que el modelo lo explique sin inventar. */
const HEALTH_MEANING: Record<string, string> = {
  missing_key: 'the WhatsApp link lost the key it uses to read archiving (often after re-linking): archiving does not sync until the number is re-synced',
  sync_failed: 'reading the archive state from WhatsApp failed: archiving does not sync until the number is re-synced',
  push_failing: 'chats archived here keep failing to reach the phone',
  no_events: 'no archive change has arrived from the phone in a week while the line is active: archiving from the phone is probably not arriving',
};

function lastDigits(address: string | null | undefined): string | null {
  const d = String(address ?? '').replace(/\D/g, '');
  return d.length >= 4 ? d.slice(-4) : null;
}

function mailDomain(address: string | null | undefined): string | null {
  const at = String(address ?? '').split('@')[1];
  return at ? at.toLowerCase() : null;
}

export async function inboxAccountsStatus(owner: string) {
  const rows = await listAccounts(owner);
  const ids = rows.filter((r) => r.kind === 'whatsapp').map((r) => r.id);
  const pending = new Map<string, number>();
  if (ids.length) {
    const found = (await getDb()
      .prepare(`SELECT account_id, COUNT(*) AS n FROM wa_archive_pending WHERE app = 'inbox' AND account_id IN (${ids.map(() => '?').join(',')}) GROUP BY account_id`)
      .all(...ids)) as Array<{ account_id: string; n: number }>;
    for (const f of found) pending.set(f.account_id, Number(f.n));
  }
  const accounts = rows.map((r) => {
    const row = r as typeof r & { archive_health?: string; archive_sync_error?: string; last_archive_event_at?: string | null };
    const base = { label: r.label, kind: r.kind, status: r.status, ...(r.error ? { error: String(r.error).slice(0, 200) } : {}), lastSyncAt: r.last_sync_at };
    if (r.kind !== 'whatsapp') return { ...base, mail: r.provider === 'microsoft' ? 'outlook' : 'gmail', domain: mailDomain(r.address) };
    const syncs = ARCHIVE_SYNC_PROVIDERS.has(String(r.provider));
    const health = row.archive_health || (row.archive_sync_error ? 'sync_failed' : '');
    return {
      ...base,
      numberEndsIn: lastDigits(r.address),
      archiveSync: !syncs
        ? { state: 'not_supported', meaning: 'this connection type does not sync archiving with the phone' }
        : r.status !== 'connected'
          ? { state: 'paused', meaning: 'the number is not connected, so nothing syncs until it reconnects' }
          : health
            ? { state: 'broken', code: health, meaning: HEALTH_MEANING[health] ?? 'archiving is not syncing' }
            : { state: 'ok', meaning: 'archiving syncs both ways: archived on the phone shows archived here, and archived here archives on the phone' },
      lastArchiveFromPhoneAt: row.last_archive_event_at ?? null,
      // Avisos de archivado del teléfono cuyo chat todavía no se importó: NO es cuántos chats están archivados.
      ...(pending.get(r.id)
        ? {
            pendingArchiveEventsForChatsNotImportedYet: pending.get(r.id),
            pendingArchiveEventsMeaning:
              'archive changes from the phone for chats that are not in Inbox yet; they apply when those chats arrive. This is NOT the number of archived chats: for counts use inbox_chats.',
          }
        : {}),
    };
  });
  return {
    accounts,
    where: { settings: '/app/inbox/settings', resync: 'Inbox › Settings › the WhatsApp number › Re-sync (Volver a sincronizar)' },
  };
}

export const inboxAccountTools: AssistantTool[] = [
  readTool({
    name: 'inbox_accounts',
    // Inbox es personal: no depende de las apps del workspace.
    app: 'inbox',
    description:
      "The person's own Inbox accounts (WhatsApp numbers, Gmail, Outlook): whether each is connected, when it last synced, and for WhatsApp whether archiving syncs with the phone both ways (state ok, broken with the reason, paused, or not_supported). Inbox accounts are NOT the workspace connections or webhooks: always use this tool for questions about Inbox's accounts, connection or sync ('is archive sync working', 'is my WhatsApp connected', 'why didn't my archived chat show up'). Numbers come only as their last 4 digits.",
    input: z.object({}),
    run: async (ctx) => {
      if (delegatedIdentity()) return { error: 'not_available_here' };
      return inboxAccountsStatus(ctx.personId);
    },
  }),
];
