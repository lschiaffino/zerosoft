/**
 * Abrir un grupo de una cuenta de WhatsApp administrada con la configuración
 * incompleta: el panel muestra los ajustes (no arma el proveedor) y, al actuar,
 * el error dice qué falta. Datos inventados.
 */
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAccount, upsertThread, getThreadRow, type AccountRow } from '@/lib/inbox/core';
import { fetchWhatsappMedia, waCapsFor, waProviderFor } from '@/lib/inbox/whatsapp';
import { groupSettingsOf } from '@/lib/inbox/wa-group-members';
import { waDetails } from '@/lib/inbox/wa-meta';
import { PROVIDER_CAPS } from '@/lib/groups-provider';
import { makeUser } from './helpers';

afterEach(() => {
  vi.unstubAllEnvs();
});

let owner = '';
let account: AccountRow;

beforeAll(async () => {
  const u = await makeUser('ib-gs-cfg');
  owner = u.id;
  // Administrada y marcada conectada, pero sin la instancia guardada.
  account = await createAccount(owner, { kind: 'whatsapp', provider: 'managed', label: 'WhatsApp' });
  account = { ...account, status: 'connected' };
});

describe('ajustes del grupo con la configuración incompleta', () => {
  it('abrir el grupo no se rompe: los ajustes salen con lo que puede el servidor', async () => {
    const g = await upsertThread(account, { externalId: '120363000000077001@g.us', kind: 'group', title: 'Equipo de prueba' });
    const d = await waDetails(owner, await getThreadRow(owner, g.id), account);
    expect(d.settings).toMatchObject({ announce: false, locked: false, ephemeral: 0, canEphemeral: PROVIDER_CAPS.managed.ephemeral, canRemovePicture: !!PROVIDER_CAPS.managed.pictureRemove });
  });

  it('las capacidades salen del tipo de cuenta, sin armar el proveedor', () => {
    expect(waCapsFor({ kind: 'whatsapp', provider: 'managed' })).toBe(PROVIDER_CAPS.managed);
    expect(waCapsFor({ kind: 'whatsapp', provider: 'fake' })).toBe(PROVIDER_CAPS.fake);
    expect(waCapsFor({ kind: 'whatsapp', provider: '' })).toBeNull();
    expect(waCapsFor({ kind: 'gmail', provider: 'managed' })).toBeNull();
    // Sin proveedor conocido: nada se ofrece, pero tampoco lanza.
    expect(groupSettingsOf({ info: '{}' }, { ...account, provider: '' })).toMatchObject({ canEphemeral: false, canRemovePicture: false });
  });

  it('al actuar, el error dice qué falta: el servidor sin configurar o la cuenta sin vincular', async () => {
    vi.stubEnv('GROUPS_BRIDGE_URL', '');
    vi.stubEnv('INBOX_BRIDGE_URL', '');
    expect(() => waProviderFor(account)).toThrow(expect.objectContaining({ code: 'whatsapp_unavailable' }));
    // Para bajar un archivo sigue siendo "la línea no está" (se reintenta al volver), no "no existe".
    await expect(fetchWhatsappMedia(account, JSON.stringify({ providerMessageId: 'm1', chatId: '120363000000077001@g.us' }))).rejects.toMatchObject({ code: 'not_connected' });
    vi.stubEnv('GROUPS_BRIDGE_URL', 'https://bridge.example.test');
    vi.stubEnv('GROUPS_BRIDGE_KEY', 'clave-de-prueba');
    expect(() => waProviderFor(account)).toThrow(expect.objectContaining({ code: 'not_connected' }));
  });
});
