import { describe, expect, it } from 'vitest';
import { CHAT_LIMITS, parseAgentSession, toolLine } from '@/lib/crew/chat';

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
});
