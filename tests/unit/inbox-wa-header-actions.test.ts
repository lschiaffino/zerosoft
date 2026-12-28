import { describe, expect, it } from 'vitest';
import en from '@/messages/en/inbox.json';
import es from '@/messages/es/inbox.json';
import pt from '@/messages/pt/inbox.json';
import enCommon from '@/messages/en/common.json';
import esCommon from '@/messages/es/common.json';
import ptCommon from '@/messages/pt/common.json';
import { readFileSync } from 'node:fs';

/** Textos que usan la cabecera y el campo de la conversación de WhatsApp (las acciones de Inbox). */
const MORE = ['pin', 'unpin', 'read', 'unread', 'mute8h', 'muteWeek', 'unmute', 'clearFollowUp', 'unsnooze', 'aiDraft', 'delete', 'deleteConfirm', 'deleteYes', 'cancel'];
const ACTIONS = ['done', 'undone', 'snooze', 'followUp', 'move', 'notes', 'more', 'rename', 'save'];

describe('acciones de Inbox en la conversación de WhatsApp', () => {
  for (const [lang, d, common] of [['en', en, enCommon], ['es', es, esCommon], ['pt', pt, ptCommon]] as const) {
    it(`${lang}: textos de cabecera, menú y campo`, () => {
      const msgs = d as unknown as Record<string, Record<string, unknown>>;
      for (const k of MORE) expect(msgs.more[k], `more.${k}`).toBeTruthy();
      for (const k of ACTIONS) expect(msgs.actions[k], `actions.${k}`).toBeTruthy();
      // Escribir con IA (y a qué idiomas traduce) es de la barra compartida: common.aiCompose.
      expect(Object.keys(common.aiCompose.langs).sort()).toEqual(['en', 'es', 'pt']);
      expect(common.aiCompose.open).toBeTruthy();
      for (const k of ['dictate', 'snippets', 'later']) expect(msgs.composer[k], `composer.${k}`).toBeTruthy();
    });
  }

  it('la cabecera ofrece cada acción en el menú y los íconos', () => {
    const src = readFileSync('components/inbox/wa/WaConversation.tsx', 'utf8');
    for (const a of ['snooze', 'followUp', 'move', 'unread', 'pin', 'aiDraft', 'unmute', 'clearFollowUp', 'unsnooze', 'delete']) {
      expect(src, a).toContain(`onAction('${a}')`);
    }
    // Silenciar abre el cuadro de duración (como Lines), que termina en mute8h, muteWeek o muteAlways.
    expect(src).toContain('<MuteDialog');
    expect(src).toContain("onAction(choice === '8h' ? 'mute8h' : choice === 'week' ? 'muteWeek' : 'muteAlways')");
    expect(src).toContain("onAction(thread.done ? 'undone' : 'done')");
    expect(src).toContain('onRename');
  });

  it('el campo ofrece "Ayudame a escribir" (barra compartida), dictar y snippets', () => {
    const src = readFileSync('components/inbox/wa/WaComposer.tsx', 'utf8');
    for (const k of ['<AiComposeBar', '<AiComposeButton', 'INBOX_TRANSLATE_LANGS', "key: 'ai'", "key: 'dictate'", "key: 'snippets'", 'zs:voice-dictate']) expect(src, k).toContain(k);
  });
});
