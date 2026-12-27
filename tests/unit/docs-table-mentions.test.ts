import { describe, expect, it } from 'vitest';
import { pageReminders } from '@/lib/docs-reminders';
import { sanitizeBlocks } from '@/lib/docs-sanitize';
import type { DocsBlock } from '@/lib/docs-types';

const reminder = (rid: string) => `<span data-date="2026-12-28" data-time="09:00" data-remind="2026-12-28T12:00:00.000Z" data-rid="${rid}">Dec 28, 2026 09:00</span>`;
const RID = '0b0f6f0e-1f5c-4a39-9d53-0c8f6c1f2a11';

describe('Docs: fechas y recordatorios en las celdas de una tabla', () => {
  it('un recordatorio en una celda cuenta como recordatorio de la página', () => {
    const table: DocsBlock = { id: 't', type: 'table', content: '', cells: 'html', rows: [['Entrega', `Avisar ${reminder(RID)}`]] };
    expect(pageReminders([table])).toEqual([{ rid: RID, remindAt: '2026-12-28T12:00:00.000Z', date: '2026-12-28', label: 'Dec 28, 2026 09:00' }]);
  });

  it('el mismo recordatorio en una celda y en un párrafo sale una sola vez', () => {
    const blocks: DocsBlock[] = [
      { id: 'p', type: 'paragraph', content: reminder(RID) },
      { id: 't', type: 'table', content: '', cells: 'html', rows: [[reminder(RID)]] },
    ];
    expect(pageReminders(blocks)).toHaveLength(1);
  });

  it('una tabla de texto plano no arma recordatorios con lo que parece una etiqueta', () => {
    const table: DocsBlock = { id: 't', type: 'table', content: '', rows: [[reminder(RID)]] };
    expect(pageReminders([table])).toEqual([]);
  });

  it('el saneado conserva la fecha de una celda y descarta lo que no es una fecha válida', () => {
    const [clean] = sanitizeBlocks([
      { id: 't', type: 'table', content: '', cells: 'html', rows: [[`Para ${reminder(RID)}`, '<span data-date="ayer" onclick="x()">mal</span>']] },
    ] as DocsBlock[]);
    expect(clean.rows?.[0][0]).toContain('data-date="2026-12-28"');
    expect(clean.rows?.[0][0]).toContain(`data-rid="${RID}"`);
    expect(clean.rows?.[0][1]).toBe('mal');
  });
});
