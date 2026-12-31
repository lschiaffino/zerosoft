/**
 * Lines e Inbox: lo que no hace falta para pintar los mensajes de un chat no viaja en el JS de abrirlo. El panel de
 * detalles (Lines), el panel de info y el de la persona de un correo (Inbox), el hilo de correo, los cuadros que se
 * abren a pedido, la ficha de una persona, el menú del toque largo y el panel de HubSpot llegan por
 * components/groups/wa/lazy-dialogs.tsx, components/groups/lazy-parts.tsx o components/inbox/lazy-parts.tsx
 * (next/dynamic), nunca con un import directo desde lo que siempre se carga. Los tipos sí se pueden importar.
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const ALWAYS_LOADED = [
  'components/groups/ChatThread.tsx',
  'components/groups/InboxShell.tsx',
  'components/groups/person-sheet.tsx',
  'components/inbox/InboxApp.tsx',
  'components/inbox/Composer.tsx',
  'components/inbox/wa/WaConversation.tsx',
  'components/inbox/wa/WaComposer.tsx',
  'components/inbox/wa/person-sheet.tsx',
];
const LAZY = [
  'ChatDetails',
  'TaskModal',
  'HubspotDock',
  'ReportDialog',
  'PollDialog',
  'EventDialog',
  'AvailabilityDialog',
  'ContactPicker',
  'ContactSheet',
  'TouchMessageMenu',
  'StickerPanel',
  'ContactPanel',
  'EmailPersonPanel',
  'Conversation',
  'InboxNewChat',
  'SubscriptionsDialog',
  'ZeroDialog',
  'ThreadTeam',
];

function staticImports(file: string): Array<{ what: string; from: string; text: string }> {
  const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
  return [...src.matchAll(/^import\s+(?!type\b)([^;]*?)\s+from\s+'([^']+)';/gms)].map((m) => ({ what: m[1].trim(), from: m[2], text: m[0].replace(/\s+/g, ' ') }));
}

describe('lo que no hace falta para pintar un chat va aparte', () => {
  it('ningún import directo (que no sea de tipos) desde lo que siempre se carga', () => {
    const bad: string[] = [];
    for (const file of ALWAYS_LOADED) {
      for (const imp of staticImports(file)) {
        const name = imp.from.split('/').pop()!;
        if (LAZY.includes(name) && !/^\{\s*type\s[^}]*\}$/.test(imp.what)) bad.push(`${file}: ${imp.text}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('los módulos diferidos usan next/dynamic sin render en el servidor (salvo el hilo de correo, que sí se arma en el servidor)', () => {
    const read = (f: string) => fs.readFileSync(path.join(process.cwd(), f), 'utf8');
    const dialogs = read('components/groups/wa/lazy-dialogs.tsx');
    expect(dialogs).toMatch(/dynamic\(load, \{ ssr: false/);
    for (const name of ['HubspotDock', 'ContactSheet', 'TouchMessageMenu']) expect(dialogs).toMatch(new RegExp(`export const ${name} = dynamic\\(\\w+, \\{ ssr: false`));
    for (const name of ['ContactPicker', 'PollDialog', 'EventDialog', 'ReportDialog', 'AvailabilityDialog']) expect(dialogs).toMatch(new RegExp(`export const ${name} = whenShown\\(`));
    const inbox = read('components/inbox/lazy-parts.tsx');
    for (const name of ['ContactPanel', 'EmailPersonPanel']) expect(inbox).toMatch(new RegExp(`export const ${name} = dynamic\\(\\w+, \\{ ssr: false`));
    expect(inbox).toMatch(/export const Conversation = dynamic\(loadConversation\);/);
    const lines = read('components/groups/lazy-parts.tsx');
    expect(lines).toMatch(/const LazyDetails = dynamic\(loadDetails, \{ ssr: false/);
  });

  // Un CSS que llega después con un pedazo diferido (Next lo agrega como <link precedence>) frena los renders de React
  // hasta que se baja: en una red lenta, lo escrito en el composer no aparecía y Enter no mandaba nada. Por eso el CSS
  // de cada módulo diferido lo importa también el módulo que lo difiere, que viaja con el chat.
  it('el CSS de cada módulo diferido viaja con el chat', () => {
    const wrappers = ['components/groups/wa/lazy-panels.tsx', 'components/groups/wa/lazy-dialogs.tsx', 'components/groups/lazy-parts.tsx', 'components/inbox/lazy-parts.tsx'];
    const cssOf = (src: string) => [...src.matchAll(/^import\s+'([^']+\.css)';/gm)].map((m) => m[1]);
    const missing: string[] = [];
    for (const wrapper of wrappers) {
      const src = fs.readFileSync(path.join(process.cwd(), wrapper), 'utf8');
      const own = new Set(cssOf(src));
      for (const m of src.matchAll(/import\('(\.{1,2}\/[^']+)'\)/g)) {
        const base = path.join(path.dirname(wrapper), m[1]);
        const file = ['.tsx', '.ts'].map((ext) => base + ext).find((f) => fs.existsSync(path.join(process.cwd(), f)));
        if (!file) continue;
        for (const css of cssOf(fs.readFileSync(path.join(process.cwd(), file), 'utf8'))) if (!own.has(css)) missing.push(`${wrapper}: ${css} (${file})`);
      }
    }
    expect(missing).toEqual([]);
  });
});
