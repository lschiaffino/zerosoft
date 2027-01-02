import { describe, expect, it } from 'vitest';
import { SUB_ISSUE_KEYS, linearTemplateToItem, prosemirrorToMarkdown } from '@/lib/track-linear-templates';

const teamExt = (t: { name?: string; key?: string }) => `name:${(t.name || t.key || '').toLowerCase()}`;

describe('plantillas de Linear → items del import', () => {
  it('solo trae las de issue, con nombre e id', () => {
    expect(linearTemplateToItem({ id: 'p', name: 'Launch', type: 'project', templateData: {} }, teamExt)).toBeNull();
    expect(linearTemplateToItem({ id: 'd', name: 'Spec', type: 'document', templateData: {} }, teamExt)).toBeNull();
    expect(linearTemplateToItem({ id: 'x', name: '  ', type: 'issue', templateData: {} }, teamExt)).toBeNull();
    expect(linearTemplateToItem({ name: 'Bug', type: 'issue', templateData: {} }, teamExt)).toBeNull();
  });

  it('lee templateData como objeto o como string JSON, y la plantilla del workspace queda sin team', () => {
    const data = { title: 'Bug: ', priority: 3, estimate: 2, stateId: 's1', assigneeId: 'u1', labelIds: ['l1', 42, 'l2'] };
    const asObject = linearTemplateToItem({ id: 't1', name: 'Bug', type: 'issue', team: { key: 'ENG', name: 'Engineering' }, templateData: data, updatedAt: '2026-12-01T10:00:00Z' }, teamExt)!;
    const asString = linearTemplateToItem({ id: 't1', name: 'Bug', type: 'issue', team: { key: 'ENG', name: 'Engineering' }, templateData: JSON.stringify(data), updatedAt: '2026-12-01T10:00:00Z' }, teamExt)!;
    expect(asString).toEqual(asObject);
    expect(asObject).toMatchObject({
      extId: 't1',
      teamExtId: 'name:engineering',
      title: 'Bug: ',
      priority: 'medium',
      estimate: 2,
      stateLinearId: 's1',
      assigneeLinearId: 'u1',
      labelLinearIds: ['l1', 'l2'],
      subIssues: [],
      updatedAt: '2026-12-01T10:00:00.000Z',
    });
    const ws = linearTemplateToItem({ id: 't2', name: 'Chore', type: 'issue', team: null, templateData: 'not json' }, teamExt)!;
    expect(ws).toMatchObject({ teamExtId: null, title: '', description: '', priority: 'none', estimate: null, labelLinearIds: [] });
  });

  it('sub-issues sueltos o con su propio templateData; descarta los sin título y corta en el tope', () => {
    const item = linearTemplateToItem(
      {
        id: 't3',
        name: 'Release',
        type: 'issue',
        templateData: {
          subIssues: [
            { title: 'QA', priority: 1, assigneeId: 'u1', stateId: 's-todo' },
            { templateData: JSON.stringify({ title: 'Docs', description: 'Write them', estimate: 1 }) },
            { title: '   ' },
            'garbage',
          ],
        },
      },
      teamExt,
    )!;
    expect(item.subIssues).toEqual([
      { title: 'QA', description: '', priority: 'urgent', stateLinearId: 's-todo', assigneeLinearId: 'u1', estimate: null },
      { title: 'Docs', description: 'Write them', priority: 'none', stateLinearId: null, assigneeLinearId: null, estimate: 1 },
    ]);
    const many = linearTemplateToItem({ id: 't4', name: 'Many', type: 'issue', templateData: { children: Array.from({ length: 40 }, (_, i) => ({ title: `Step ${i}` })) } }, teamExt)!;
    expect(many.subIssues).toHaveLength(25);
  });

  it('acepta las dos claves de sub-issues de templateData (Linear no documenta el nombre) y toma la primera lista no vacía', () => {
    expect(SUB_ISSUE_KEYS).toEqual(['subIssues', 'children']);
    const both = linearTemplateToItem(
      { id: 't5', name: 'Both', type: 'issue', templateData: JSON.stringify({ subIssues: [], children: [{ title: 'From children' }] }) },
      teamExt,
    )!;
    expect(both.subIssues.map((s) => s.title)).toEqual(['From children']);
    const first = linearTemplateToItem(
      { id: 't6', name: 'First', type: 'issue', templateData: { subIssues: [{ title: 'A' }], children: [{ title: 'B' }] } },
      teamExt,
    )!;
    expect(first.subIssues.map((s) => s.title)).toEqual(['A']);
    const none = linearTemplateToItem({ id: 't7', name: 'None', type: 'issue', templateData: { children: 'nope' } }, teamExt)!;
    expect(none.subIssues).toEqual([]);
  });

  it('pasa la descripción ProseMirror a markdown (la markdown gana si viene)', () => {
    const doc = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Context' }] },
        {
          type: 'paragraph',
          content: [
            { type: 'text', text: 'See ' },
            { type: 'text', text: 'docs', marks: [{ type: 'link', attrs: { href: 'https://example.com' } }] },
            { type: 'text', text: ' and ' },
            { type: 'text', text: 'run', marks: [{ type: 'code' }] },
            { type: 'text', text: ' it', marks: [{ type: 'bold' }] },
          ],
        },
        { type: 'bulletList', content: [{ type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'one' }] }] }, { type: 'listItem', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'two' }] }] }] },
        { type: 'taskList', content: [{ type: 'taskItem', attrs: { done: true }, content: [{ type: 'paragraph', content: [{ type: 'text', text: 'checked' }] }] }] },
        { type: 'codeBlock', attrs: { language: 'sh' }, content: [{ type: 'text', text: 'npm test' }] },
      ],
    };
    expect(prosemirrorToMarkdown(doc)).toBe('### Context\n\nSee [docs](https://example.com) and `run` **it**\n\n- one\n- two\n\n- [x] checked\n\n```sh\nnpm test\n```');
    expect(prosemirrorToMarkdown(JSON.stringify(doc))).toBe(prosemirrorToMarkdown(doc));
    expect(prosemirrorToMarkdown(null)).toBe('');
    const both = linearTemplateToItem({ id: 't5', name: 'B', type: 'issue', templateData: { description: 'Plain', descriptionData: doc } }, teamExt)!;
    expect(both.description).toBe('Plain');
  });
});
