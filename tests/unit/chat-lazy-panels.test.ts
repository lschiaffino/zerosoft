/**
 * Lines e Inbox: lo que se abre a pedido (panel de emojis, vista previa de adjuntos con su editor, info de un mensaje,
 * visor de fotos) no viaja en el JS de abrir un chat. Las pantallas que siempre se cargan lo traen por
 * components/groups/wa/lazy-panels.tsx (next/dynamic), nunca con un import directo; los tipos sí se pueden importar.
 */
import fs from 'fs';
import path from 'path';
import { describe, expect, it } from 'vitest';

const ALWAYS_LOADED = [
  'components/groups/ChatThread.tsx',
  'components/groups/InboxShell.tsx',
  'components/groups/ChatDetails.tsx',
  'components/groups/wa/ContactSheet.tsx',
  'components/groups/wa/SharedMedia.tsx',
  'components/groups/wa/useEmojiSuggest.tsx',
  'components/inbox/InboxApp.tsx',
  'components/inbox/wa/WaConversation.tsx',
  'components/inbox/wa/WaComposer.tsx',
  'components/inbox/wa/ContactPanel.tsx',
];
const LAZY = ['EmojiPicker', 'AttachPreview', 'MessageInfo', 'MediaViewer', 'ImageEditor'];

describe('paneles a pedido fuera del JS del chat', () => {
  it('ningún import directo (que no sea de tipos) de los paneles pesados', () => {
    const bad: string[] = [];
    for (const file of ALWAYS_LOADED) {
      const src = fs.readFileSync(path.join(process.cwd(), file), 'utf8');
      for (const m of src.matchAll(/^import\s+(?!type\b)([^;]*?)\s+from\s+'([^']+)';/gms)) {
        const [, what, from] = m;
        const name = from.split('/').pop()!;
        if (LAZY.includes(name) && !/^\{\s*type\s[^}]*\}$/.test(what.trim())) bad.push(`${file}: ${m[0].replace(/\s+/g, ' ')}`);
      }
    }
    expect(bad).toEqual([]);
  });

  it('lazy-panels los carga con next/dynamic sin render en el servidor', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'components/groups/wa/lazy-panels.tsx'), 'utf8');
    for (const name of ['EmojiPicker', 'AttachPreview', 'MessageInfo', 'MediaViewer']) {
      expect(src).toMatch(new RegExp(`export const ${name} = dynamic\\(\\w+, \\{ ssr: false`));
    }
  });
});
