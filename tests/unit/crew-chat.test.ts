import { describe, expect, it } from 'vitest';
import { CHAT_LIMITS, claudeEditDiffs, codexPatchDiffs, isSessionId, parseAgentSession, toolLine } from '@/lib/crew/chat';

const line = (o: unknown) => JSON.stringify(o);

describe('Crew: chat del agente desde su sesión', () => {
  it('Claude Code: pedidos, respuestas y herramientas; sin resultados de herramientas ni mensajes internos', () => {
    const jsonl = [
      line({ type: 'user', message: { role: 'user', content: 'Add a getting started section' } }),
      line({ type: 'user', isMeta: true, message: { role: 'user', content: 'Caveat: internal' } }),
      line({ type: 'user', message: { role: 'user', content: '<command-name>/clear</command-name>' } }),
      line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'thinking', thinking: 'hmm' }, { type: 'tool_use', name: 'Read', input: { file_path: 'README.md' } }] } }),
      line({ type: 'user', message: { role: 'user', content: [{ type: 'tool_result', content: 'file body' }] } }),
      line({ type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Bash', input: { command: 'npm  test\n --silent' } }, { type: 'text', text: 'Done.' }] } }),
      'not json',
      '',
    ].join('\n');
    expect(parseAgentSession(jsonl)).toEqual([
      { role: 'user', text: 'Add a getting started section' },
      { role: 'tool', text: 'Read README.md' },
      { role: 'tool', text: 'Bash npm test --silent' },
      { role: 'agent', text: 'Done.' },
    ]);
  });

  it('Codex: mensajes y llamadas a funciones, nuevo y viejo formato; sin el contexto del entorno', () => {
    const jsonl = [
      line({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '<environment_context>cwd</environment_context>' }] } }),
      line({ type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: 'Fix the login' }] } }),
      line({ type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['bash', '-lc', 'ls'] }) } }),
      line({ type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'Fixed.' }] }),
    ].join('\n');
    expect(parseAgentSession(jsonl)).toEqual([
      { role: 'user', text: 'Fix the login' },
      { role: 'tool', text: 'shell bash -lc ls' },
      { role: 'agent', text: 'Fixed.' },
    ]);
  });

  it('tapa secretos, recorta textos largos y se queda con los últimos mensajes', () => {
    const secret = 'sk-ant-abcdefghijklmnop';
    const out = parseAgentSession(line({ type: 'user', message: { content: `key ${secret}` } }), [secret]);
    expect(out[0].text).not.toContain(secret);
    const long = parseAgentSession(line({ type: 'assistant', message: { content: 'x'.repeat(CHAT_LIMITS.text + 50) } }));
    expect(long[0].text.length).toBe(CHAT_LIMITS.text + 1);
    const many = Array.from({ length: CHAT_LIMITS.messages + 20 }, (_, i) => line({ type: 'user', message: { content: `m${i}` } })).join('\n');
    const kept = parseAgentSession(many);
    expect(kept).toHaveLength(CHAT_LIMITS.messages);
    expect(kept.at(-1)?.text).toBe(`m${CHAT_LIMITS.messages + 19}`);
    expect(toolLine('Grep', { pattern: 'a'.repeat(400) }).length).toBe(CHAT_LIMITS.tool + 1);
    expect(toolLine('TodoWrite', {})).toBe('TodoWrite');
  });

  it('el diff de cada edición: Edit, MultiEdit y Write de Claude Code; apply_patch de Codex', () => {
    const jsonl = [
      line({
        type: 'assistant',
        message: {
          content: [
            { type: 'tool_use', name: 'Edit', input: { file_path: 'a.ts', old_string: 'one\ntwo', new_string: 'one\nTWO' } },
            { type: 'tool_use', name: 'MultiEdit', input: { file_path: 'b.ts', edits: [{ old_string: 'x', new_string: 'y' }] } },
            { type: 'tool_use', name: 'Write', input: { file_path: 'c.md', content: '# Hi\n' } },
            { type: 'tool_use', name: 'Read', input: { file_path: 'd.ts' } },
          ],
        },
      }),
      line({ type: 'response_item', payload: { type: 'custom_tool_call', name: 'apply_patch', input: '*** Begin Patch\n*** Update File: e.py\n@@\n def f():\n-    return 1\n+    return 2\n*** End Patch' } }),
      line({ type: 'response_item', payload: { type: 'function_call', name: 'shell', arguments: JSON.stringify({ command: ['apply_patch', '*** Begin Patch\n*** Add File: f.txt\n+new\n*** End Patch'] }) } }),
    ].join('\n');
    const out = parseAgentSession(jsonl);
    expect(out[0].diffs).toEqual([{ file: 'a.ts', lines: [{ k: 'del', t: 'one' }, { k: 'del', t: 'two' }, { k: 'add', t: 'one' }, { k: 'add', t: 'TWO' }], more: 0 }]);
    expect(out[1].diffs?.[0].lines).toEqual([{ k: 'del', t: 'x' }, { k: 'add', t: 'y' }]);
    expect(out[2].diffs?.[0]).toEqual({ file: 'c.md', lines: [{ k: 'add', t: '# Hi' }], more: 0 });
    expect(out[3]).toEqual({ role: 'tool', text: 'Read d.ts' });
    expect(out[4]).toMatchObject({ text: 'apply_patch e.py', diffs: [{ file: 'e.py', lines: [{ k: 'ctx', t: 'def f():' }, { k: 'del', t: '    return 1' }, { k: 'add', t: '    return 2' }] }] });
    expect(out[5]).toMatchObject({ text: 'apply_patch f.txt', diffs: [{ file: 'f.txt', lines: [{ k: 'add', t: 'new' }] }] });
    expect(codexPatchDiffs('nothing')).toEqual([]);
    expect(claudeEditDiffs('Edit', {})).toEqual([]);
  });

  it('los diffs tienen tope de líneas y largo, y tapan secretos', () => {
    const secret = 'sk-ant-abcdefghijklmnop';
    const big = Array.from({ length: CHAT_LIMITS.diffLines + 30 }, (_, i) => `l${i}`).join('\n');
    const [m] = parseAgentSession(line({ type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Write', input: { file_path: 'x', content: `${secret}\n${'y'.repeat(500)}\n${big}` } }] } }), [secret]);
    const d = m.diffs![0];
    expect(d.lines).toHaveLength(CHAT_LIMITS.diffLines);
    expect(d.more).toBe(32);
    expect(d.lines[0].t).not.toContain(secret);
    expect(d.lines[1].t.length).toBe(CHAT_LIMITS.diffLine + 1);
  });

  it('ids de sesión: solo UUID', () => {
    expect(isSessionId('0f8fad5b-d9cb-469f-a165-70867728950e')).toBe(true);
    expect(isSessionId('../etc/passwd')).toBe(false);
    expect(isSessionId('0f8fad5b-d9cb-469f-a165-70867728950e; rm -rf /')).toBe(false);
  });
});
