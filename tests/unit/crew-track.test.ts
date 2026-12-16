import { describe, expect, it } from 'vitest';
import { branchFor, crewShouldStart, issueTaskPrompt, issueTaskTitle, LIMITS, prBodyFor } from '@/lib/crew/types';
import { parseClosingIdentifiers, parseIssueIdentifiers } from '@/lib/track-github';

describe('Crew desde un issue de Track', () => {
  it('el título lleva el identificador adelante, y la rama también', () => {
    const title = issueTaskTitle('ZER-12', '  Fix   the login\nredirect ');
    expect(title).toBe('ZER-12 Fix the login redirect');
    expect(branchFor(title, 'abcdef123')).toBe('crew/zer-12-fix-the-login-redirect-abcdef');
    expect(issueTaskTitle('ZER-12', 'x'.repeat(500))).toHaveLength(LIMITS.title);
  });

  it('el pedido tiene título, descripción y link; sin descripción no deja renglones vacíos', () => {
    expect(issueTaskPrompt({ identifier: 'ZER-12', title: 'Fix it', description: 'Steps\n1. sign in', url: 'https://zerosoft.ai/app/track/issues/u1' })).toBe(
      'ZER-12: Fix it\n\nSteps\n1. sign in\n\nTrack: https://zerosoft.ai/app/track/issues/u1',
    );
    expect(issueTaskPrompt({ identifier: 'ZER-12', title: 'Fix it', description: '  ', url: 'https://x/y' })).toBe('ZER-12: Fix it\n\nTrack: https://x/y');
    expect(issueTaskPrompt({ identifier: 'ZER-1', title: 't', description: 'd'.repeat(20_000), url: 'u' }).length).toBe(LIMITS.prompt);
  });

  it('el PR cierra el issue con "Fixes <id>", que la integración de GitHub de Track reconoce', () => {
    const body = prBodyFor({ prompt: 'Do it', agent: 'claude-code', branch: 'crew/zer-12-x', baseBranch: 'main', closes: 'ZER-12' });
    expect(body.endsWith('\n\nFixes ZER-12')).toBe(true);
    expect(parseClosingIdentifiers(body, ['ZER'])).toEqual(['ZER-12']);
    expect(parseIssueIdentifiers('ZER-12 Fix the login redirect', ['ZER'])).toEqual(['ZER-12']);
  });

  it('sin issue, o con un identificador raro, no agrega nada', () => {
    const plain = prBodyFor({ prompt: 'Do it', agent: 'codex', branch: 'b', baseBranch: 'main' });
    expect(plain).not.toContain('Fixes');
    expect(plain).toContain('Codex');
    expect(prBodyFor({ prompt: 'p', agent: 'codex', branch: 'b', baseBranch: 'main', closes: 'ZER-1\nFixes OTHER-2' })).not.toContain('Fixes');
  });
});

describe('Crew toma el issue', () => {
  it('pasa a en curso desde backlog, por hacer o triage', () => {
    expect(crewShouldStart('backlog', false)).toBe(true);
    expect(crewShouldStart('todo', false)).toBe(true);
    expect(crewShouldStart('', true)).toBe(true);
    expect(crewShouldStart('todo', true)).toBe(true);
  });

  it('no mueve un issue en curso, hecho o cancelado', () => {
    expect(crewShouldStart('in_progress', false)).toBe(false);
    expect(crewShouldStart('done', false)).toBe(false);
    expect(crewShouldStart('cancelled', false)).toBe(false);
    expect(crewShouldStart('done', true)).toBe(false);
  });
});
