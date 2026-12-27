import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createConnection } from '@/lib/fleet/core';
import { crewActorOf } from '@/lib/crew/http';
import {
  addTab,
  allTabs,
  bracketedPaste,
  closeTab,
  cycleLeaf,
  cycleTab,
  defaultLayout,
  IDE_LIMITS,
  leaves,
  moveTab,
  parseLayout,
  setRatio,
  splitWith,
  tab,
  workspaceActivity,
  type IdeSplit,
} from '@/lib/crew/ide';
import { edgeAt } from '@/components/crew/IdePanes';
import { fakeAttach, fakeDrop, fakeInput, fakeResize, fakeWorkspacePatch } from '@/lib/crew/term-fake';
import { parseResize, ptyCommand, setWorkspacePreview, workspaceAgentEnv, workspaceEnvFile, workspacePreview } from '@/lib/crew/runner';
import {
  createWorkspace,
  deleteWorkspace,
  listWorkspaces,
  openWorkspacePr,
  ownWorkspace,
  removePersonWorkspaces,
  startWorkspace,
  updateWorkspace,
  workspaceDiff,
  workspaceForTerminal,
  workspacePrompt,
} from '@/lib/crew/workspaces';
import { notifyWorkspaceAttention, saveNotifyPref } from '@/lib/crew/notify';
import { asMember, asOwner, workspaceWithMember } from './access-helpers';

beforeEach(() => {
  vi.stubEnv('FLEET_FAKE', '1');
  vi.stubEnv('CREW_RUNNER_FAKE', '1');
});
afterEach(() => vi.unstubAllEnvs());

describe('Crew: árbol de paneles', () => {
  it('dividir, mover pestañas a un borde o al centro y cerrar colapsa los paneles vacíos', () => {
    let l = defaultLayout('agent');
    const agent = allTabs(l)[0];
    expect(agent.kind).toBe('agent');
    l = splitWith(l, tab('terminal'), 'row');
    expect(l.root.type).toBe('split');
    expect((l.root as IdeSplit).dir).toBe('row');
    const [left, right] = leaves(l.root);
    expect(left.tabs.map((x) => x.id)).toEqual([agent.id]);
    expect(right.tabs[0].kind).toBe('terminal');
    // El foco queda en el panel nuevo.
    expect(l.focus).toBe(right.id);

    // La terminal al centro del panel del agente: un solo panel con dos pestañas.
    const term = right.tabs[0].id;
    l = moveTab(l, term, left.id, 'center');
    expect(l.root.type).toBe('leaf');
    expect(allTabs(l).map((x) => x.id)).toEqual([agent.id, term]);

    // A un borde de su propio panel: lo divide abajo.
    l = moveTab(l, term, leaves(l.root)[0].id, 'bottom');
    expect((l.root as IdeSplit).dir).toBe('col');
    expect(leaves(l.root)[1].tabs[0].id).toBe(term);
    // La única pestaña de un panel a su propio borde: nada.
    const same = moveTab(l, term, leaves(l.root)[1].id, 'left');
    expect(same).toBe(l);

    // Cerrar la terminal deja el agente solo; cerrar todo deja una terminal (nunca un IDE vacío).
    l = closeTab(l, term);
    expect(l.root.type).toBe('leaf');
    l = closeTab(l, agent.id);
    expect(allTabs(l)).toHaveLength(1);
    expect(allTabs(l)[0].kind).toBe('terminal');
  });

  it('pestañas y paneles en ronda, tope de pestañas y de paneles, proporción entre 0,15 y 0,85', () => {
    let l = defaultLayout('agent');
    l = addTab(l, tab('changes'));
    l = addTab(l, tab('pr'));
    const leaf = () => leaves(l.root)[0];
    expect(leaf().active).toBe(leaf().tabs[2].id);
    l = cycleTab(l, 1);
    expect(leaf().active).toBe(leaf().tabs[0].id);
    l = cycleTab(l, -1);
    expect(leaf().active).toBe(leaf().tabs[2].id);

    for (let i = 0; i < 20; i += 1) l = addTab(l, tab('terminal'));
    expect(allTabs(l)).toHaveLength(IDE_LIMITS.tabs);

    let s = defaultLayout('terminal');
    for (let i = 0; i < 10; i += 1) s = splitWith(s, tab('terminal'), i % 2 ? 'row' : 'col');
    expect(leaves(s.root).length).toBeLessThanOrEqual(IDE_LIMITS.leaves);
    const first = leaves(s.root)[0].id;
    s = { ...s, focus: first };
    expect(cycleLeaf(s, 1).focus).not.toBe(first);
    expect(cycleLeaf(s, -1).focus).toBe(leaves(s.root).at(-1)!.id);

    const split = splitWith(defaultLayout('agent'), tab('terminal'), 'row');
    const id = (split.root as IdeSplit).id;
    expect((setRatio(split, id, 0.99).root as IdeSplit).ratio).toBe(0.85);
    expect((setRatio(split, id, -3).root as IdeSplit).ratio).toBe(0.15);
  });

  it('un árbol guardado roto, repetido o con ids raros se descarta', () => {
    const ok = splitWith(defaultLayout('agent'), tab('terminal'), 'col');
    expect(parseLayout(JSON.parse(JSON.stringify(ok)))).toEqual(ok);
    expect(parseLayout(null)).toBeNull();
    expect(parseLayout({ root: { type: 'leaf', id: 'l1', tabs: [], active: '' } })).toBeNull();
    expect(parseLayout({ root: { type: 'leaf', id: 'l1', tabs: [{ id: 'x;rm -rf', kind: 'terminal' }], active: 'x' } })).toBeNull();
    expect(parseLayout({ root: { type: 'leaf', id: 'l1', tabs: [{ id: 'l1', kind: 'terminal' }], active: 'l1' } })).toBeNull();
    expect(parseLayout({ root: { type: 'leaf', id: 'l1', tabs: [{ id: 't1', kind: 'browser' }], active: 't1' } })).toBeNull();
    // El foco que no existe va a la primera hoja; la proporción fuera de rango se acota.
    const fixed = parseLayout({ root: { type: 'split', id: 's1', dir: 'row', ratio: 5, a: { type: 'leaf', id: 'l1', tabs: [{ id: 't1', kind: 'agent' }], active: 'zz' }, b: { type: 'leaf', id: 'l2', tabs: [{ id: 't2', kind: 'pr' }], active: 't2' } }, focus: 'nope' });
    expect(fixed?.focus).toBe('l1');
    expect((fixed?.root as IdeSplit).ratio).toBe(0.85);
  });

  it('dónde cae lo arrastrado: un cuarto de cada borde divide, el centro suma', () => {
    const r = { left: 0, top: 0, width: 400, height: 200 };
    expect(edgeAt(r, 10, 100)).toBe('left');
    expect(edgeAt(r, 390, 100)).toBe('right');
    expect(edgeAt(r, 200, 10)).toBe('top');
    expect(edgeAt(r, 200, 190)).toBe('bottom');
    expect(edgeAt(r, 200, 100)).toBe('center');
  });

  it('actividad del workspace y pegado entre corchetes sin escapes', () => {
    expect(workspaceActivity([])).toBe('idle');
    expect(workspaceActivity(['done', 'waiting'])).toBe('waiting');
    expect(workspaceActivity(['waiting', 'working'])).toBe('working');
    expect(workspaceActivity(['done', 'done'])).toBe('done');
    expect(bracketedPaste('a\r\nb\x1b[201~c')).toBe('\x1b[200~a\nbc\x1b[201~');
  });
});

describe('Crew: terminal de prueba', () => {
  const opts = { kind: 'terminal' as const, agent: 'shell', branch: 'crew/x', repo: 'acme/web' };

  it('eco, Backspace, comandos con color, tamaño, Ctrl+C y seguir desde donde quedó', () => {
    const ws = `unit-${Math.random().toString(36).slice(2)}`;
    const got: string[] = [];
    const a = fakeAttach(ws, 'tone', opts, -1, (e) => e.type === 'out' && got.push(e.data));
    expect(a.reset).toBe(true);
    expect(a.replay).toContain('crew');
    fakeResize(ws, 'tone', opts, 120, 33);
    fakeInput(ws, 'tone', opts, 'sizx\x7fe\r');
    const out = got.join('');
    expect(out).toContain('\b \b');
    expect(out).toContain('120x33');
    fakeInput(ws, 'tone', opts, 'nope\r');
    expect(got.join('')).toContain('\x1b[31mnope: command not found');
    fakeInput(ws, 'tone', opts, 'abc\x03');
    expect(got.join('')).toMatch(/\^C\r\n/);
    const seen = got.join('').length + a.replay.length;
    a.detach();
    fakeInput(ws, 'tone', opts, 'pwd\r');
    // Reconectar desde lo visto: solo lo nuevo.
    const b = fakeAttach(ws, 'tone', opts, seen, () => {});
    expect(b.reset).toBe(false);
    expect(b.replay).toContain('/vercel/sandbox');
    expect(b.replay).not.toContain('120x33');
    b.detach();
    fakeDrop(ws);
  });

  it('el agente trabaja con cada pedido, un pegado es un solo pedido y deja cambios', async () => {
    const ws = `unit-${Math.random().toString(36).slice(2)}`;
    const agent = { ...opts, kind: 'agent' as const, agent: 'claude-code' };
    const got: string[] = [];
    fakeAttach(ws, 'aone', agent, -1, (e) => e.type === 'out' && got.push(e.data));
    fakeInput(ws, 'aone', agent, `${bracketedPaste('line one\nline two')}\r`);
    expect(fakeWorkspacePatch(ws).rounds).toBe(0);
    await new Promise((r) => setTimeout(r, 1700));
    expect(got.join('')).toContain('Done.');
    expect(got.join('').match(/Reading/g)).toHaveLength(1);
    expect(fakeWorkspacePatch(ws)).toMatchObject({ rounds: 1 });
    expect(fakeWorkspacePatch(ws).patch).toContain('README.md');
    fakeDrop(ws);
    expect(fakeWorkspacePatch(ws).rounds).toBe(0);
  });
});

describe('Crew: la PTY de la VM', () => {
  it('cada pestaña es una sesión de tmux con su id; el agente corre adentro y deja un shell al salir', () => {
    const [cmd, flag, script] = ptyCommand('aone', 'agent', 'claude-code');
    expect([cmd, flag]).toEqual(['bash', '-lc']);
    expect(script).toContain('. /tmp/crew/agent.env');
    expect(script).toContain('cd /vercel/sandbox');
    // La primera sesión del agente arranca con el pedido del issue (seed.txt) y lo borra; sin él, el agente pelado.
    expect(script).toContain(`exec tmux new-session -A -s aone 'p=$(cat /tmp/crew/seed.txt 2>/dev/null); rm -f /tmp/crew/seed.txt; if [ -n "$p" ]; then /tmp/crew-tools/node_modules/.bin/claude "$p"; else /tmp/crew-tools/node_modules/.bin/claude; fi; exec bash -l'`);
    expect(ptyCommand('tone', 'terminal', 'claude-code')[2]).toMatch(/new-session -A -s tone 'bash -l'$/);
    expect(ptyCommand('aone', 'agent', 'codex')[2]).toContain('.bin/codex "$p"; else /tmp/crew-tools/node_modules/.bin/codex; fi');
    expect(ptyCommand('aone', 'agent', 'shell')[2]).toMatch(/'bash -l'$/);
    // Retomar una sesión guardada desde el chat: el agente con su id (sin el pedido del issue); solo un UUID.
    const sid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    expect(ptyCommand('aone', 'agent', 'claude-code', sid)[2]).toContain(`'/tmp/crew-tools/node_modules/.bin/claude --resume ${sid}; exec bash -l'`);
    expect(ptyCommand('aone', 'agent', 'codex', sid)[2]).toContain(`.bin/codex resume ${sid}; exec bash -l'`);
    expect(ptyCommand('tone', 'terminal', 'claude-code', sid)[2]).toMatch(/'bash -l'$/);
    expect(() => ptyCommand('aone', 'agent', 'claude-code', 'x; rm -rf /')).toThrow('invalid_input');
    // OpenCode y Amp: su binario, sin el pedido del issue como argumento.
    expect(ptyCommand('aone', 'agent', 'opencode')[2]).toMatch(/new-session -A -s aone '\/tmp\/crew-tools\/node_modules\/\.bin\/opencode; exec bash -l'$/);
    expect(ptyCommand('aone', 'agent', 'amp')[2]).toMatch(/new-session -A -s aone '\/tmp\/crew-tools\/node_modules\/\.bin\/amp; exec bash -l'$/);
    // El id de la pestaña llega del navegador: nada que no sea [a-z0-9].
    expect(() => ptyCommand('a;rm -rf /', 'terminal', 'shell')).toThrow('invalid_input');
    expect(() => ptyCommand('', 'terminal', 'shell')).toThrow('invalid_input');
  });

  it('del navegador solo pasa el tamaño, acotado', () => {
    expect(parseResize('{"type":"resize","cols":120,"rows":40}')).toEqual({ cols: 120, rows: 40 });
    expect(parseResize('{"type":"start","command":"rm"}')).toBeNull();
    expect(parseResize('{"type":"resize","cols":99999,"rows":40}')).toBeNull();
    expect(parseResize('nope')).toBeNull();
  });
});

describe('Crew: workspaces', () => {
  it('la clave del servidor nunca entra a un workspace; la propia sí, escapada', () => {
    vi.stubEnv('CREW_ANTHROPIC_API_KEY', 'sk-ant-server-secret');
    expect(JSON.stringify(workspaceAgentEnv('claude-code', {}))).not.toContain('sk-ant-server-secret');
    expect(workspaceAgentEnv('claude-code', { anthropic: 'sk-own' })).toMatchObject({ ANTHROPIC_API_KEY: 'sk-own' });
    expect(workspaceAgentEnv('codex', { anthropic: 'sk-own' })).toEqual({});
    expect(workspaceAgentEnv('shell', { anthropic: 'sk-own', openai: 'sk-o' })).toEqual({});
    expect(workspaceAgentEnv('codex', { openai: 'sk-o' })).toEqual({ OPENAI_API_KEY: 'sk-o' });
    // OpenCode usa la clave propia de Anthropic; Amp ninguna (se entra con la cuenta de Amp).
    expect(workspaceAgentEnv('opencode', { anthropic: 'sk-own' })).toEqual({ OPENCODE_DISABLE_AUTOUPDATE: '1', ANTHROPIC_API_KEY: 'sk-own' });
    expect(workspaceAgentEnv('amp', { anthropic: 'sk-own', openai: 'sk-o' })).toEqual({});
    expect(workspaceEnvFile({ A_KEY: "it's", 'BAD;KEY': 'x' })).toBe(`export A_KEY='it'\\''s'\n`);
  });

  it('crear, quedar listo, terminal y cambios, PR, archivar, reabrir y borrar; solo la dueña', async () => {
    const w = await workspaceWithMember('crew-ws');
    const owner = crewActorOf(asOwner(w.owner));
    const member = crewActorOf(asMember(w.owner, w.member));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-ws1', repos: ['acme/web'] });
    await createConnection(member, { kind: 'github', token: 'fake-crew-ws2', repos: ['acme/web'] });

    await expect(createWorkspace(owner, { repo: 'acme/other' })).rejects.toThrow('repo_not_connected');
    const ws = await createWorkspace(owner, { repo: 'acme/web', name: '  Fix   login  ', agent: 'claude-code' });
    expect(ws).toMatchObject({ status: 'creating', name: 'Fix login', repo: 'acme/web', agent: 'claude-code' });
    expect(ws.branch).toMatch(/^crew\/fix-login-[a-z0-9]{6}$/);
    await expect(workspaceForTerminal(owner, ws.id)).rejects.toThrow('not_ready');

    await startWorkspace(ws.id);
    // Dos arranques no arman dos VMs.
    await startWorkspace(ws.id);
    expect((await ownWorkspace(owner, ws.id)).status).toBe('ready');

    // Nadie más lo ve (ni una persona del mismo workspace con el mismo repo).
    expect(await listWorkspaces(member)).toEqual([]);
    await expect(ownWorkspace(member, ws.id)).rejects.toThrow('not_found');
    await expect(workspaceDiff(member, ws.id)).rejects.toThrow('not_found');
    await expect(updateWorkspace(member, ws.id, { name: 'x' })).rejects.toThrow('not_found');
    await expect(deleteWorkspace(member, ws.id)).rejects.toThrow('not_found');

    // Sin cambios: ni diff ni PR.
    expect((await workspaceDiff(owner, ws.id)).files).toEqual([]);
    await expect(openWorkspacePr(owner, ws.id)).rejects.toThrow('no_changes');

    // El agente trabaja en la terminal y deja un cambio.
    const agent = { kind: 'agent' as const, agent: 'claude-code', branch: ws.branch, repo: ws.repo };
    fakeInput(ws.id, 'aunit', agent, 'Add a getting started section\r');
    await new Promise((r) => setTimeout(r, 1700));
    const diff = await workspaceDiff(owner, ws.id);
    expect(diff.files).toEqual([{ path: 'README.md', status: 'modified' }]);
    expect(diff.patch).toContain('Getting started');

    // Notas del diff: el texto para el agente sale del servidor, limpio.
    const text = await workspacePrompt(owner, ws.id, { notes: [{ path: 'README.md', kind: 'add', line: 5, code: '## Getting started', text: 'Say how to run tests' }] });
    expect(text).toContain('README.md, added line 5');
    expect(text).toContain('Say how to run tests');
    await expect(workspacePrompt(owner, ws.id, {})).rejects.toThrow('prompt_required');

    const withPr = await openWorkspacePr(owner, ws.id, { title: 'Getting started' });
    expect(withPr.prUrl).toMatch(/^https:\/\/github\.com\/acme\/web\/pull\/\d+$/);
    // Con el PR abierto, lo nuevo sube como otro commit.
    const pushed = await openWorkspacePr(owner, ws.id);
    expect(pushed.prNumber).toBe(withPr.prNumber);

    const renamed = await updateWorkspace(owner, ws.id, { name: 'Login fix' });
    expect(renamed.name).toBe('Login fix');
    const archived = await updateWorkspace(owner, ws.id, { archived: true });
    expect(archived.status).toBe('archived');
    await expect(workspaceForTerminal(owner, ws.id)).rejects.toThrow('not_ready');
    expect((await updateWorkspace(owner, ws.id, { archived: false })).status).toBe('ready');

    await deleteWorkspace(owner, ws.id);
    await expect(ownWorkspace(owner, ws.id)).rejects.toThrow('not_found');

    // Se va del workspace: sus workspaces también.
    const other = await createWorkspace(member, { repo: 'acme/web' });
    await removePersonWorkspaces(member.ws, member.person);
    await expect(ownWorkspace(member, other.id)).rejects.toThrow('not_found');
  });

  it('desde un issue de GitHub: nombre y pedido salen del issue, el pedido se vacía una vez; con terminal sola, sin pedido', async () => {
    const w = await workspaceWithMember('crew-ws-issue');
    const owner = crewActorOf(asOwner(w.owner));
    await createConnection(owner, { kind: 'github', token: 'fake-crew-wsi', repos: ['acme/web'] });
    await expect(createWorkspace(owner, { repo: 'acme/web', ghIssue: 999 })).rejects.toThrow('gh_issue_not_found');
    const ws = await createWorkspace(owner, { repo: 'acme/web', ghIssue: 12, agent: 'claude-code' });
    expect(ws.ghIssue).toBe(12);
    expect(ws.name).toMatch(/^#12 /);
    expect(ws.seedPrompt).toContain('#12');
    expect(ws.branch).toMatch(/^crew\/12-/);
    // Un nombre escrito gana; con terminal sola no hay a quién mandarle el pedido.
    const shell = await createWorkspace(owner, { repo: 'acme/web', ghIssue: 12, agent: 'shell', name: 'Mine' });
    expect(shell).toMatchObject({ name: 'Mine', ghIssue: 12, seedPrompt: '' });
    // Desde Track, el pedido lo arma la ruta.
    const track = await createWorkspace(owner, { repo: 'acme/web', trackTitle: 'ENG-1 Fix it', trackPrompt: 'ENG-1: fix it' });
    expect(track).toMatchObject({ name: 'ENG-1 Fix it', seedPrompt: 'ENG-1: fix it', ghIssue: null });
    const sent = await updateWorkspace(owner, ws.id, { seedSent: true });
    expect(sent.seedPrompt).toBe('');
    expect(sent.ghIssue).toBe(12);
    // Al quedar lista, el pedido pasa a la VM y la base lo vacía; la primera sesión del agente arranca con él, una vez.
    const auto = await createWorkspace(owner, { repo: 'acme/web', ghIssue: 12, agent: 'claude-code' });
    await startWorkspace(auto.id);
    expect((await ownWorkspace(owner, auto.id)).seed_prompt).toBe('');
    const opts = { kind: 'agent' as const, agent: 'claude-code', branch: auto.branch, repo: auto.repo };
    const first = fakeAttach(auto.id, 'aseed', opts, -1, () => {});
    first.detach();
    expect(first.replay).toContain('GitHub issue #12');
    const second = fakeAttach(auto.id, 'aother', opts, -1, () => {});
    second.detach();
    expect(second.replay).not.toContain('GitHub issue #12');
    fakeDrop(auto.id);
  });

  it('aviso fuera de la página: solo con "lista o falló", uno mientras siga sin leer', async () => {
    const w = await workspaceWithMember('crew-ws-attn');
    const owner = crewActorOf(asOwner(w.owner));
    const ws = { id: 'ws-attn-1', workspace_id: owner.ws, person_id: owner.person, name: 'Login fix', repo: 'acme/web' };
    await saveNotifyPref(owner, 'failed');
    expect(await notifyWorkspaceAttention(ws, 'waiting')).toBe(false);
    await saveNotifyPref(owner, 'all');
    expect(await notifyWorkspaceAttention(ws, 'waiting')).toBe(true);
    expect(await notifyWorkspaceAttention(ws, 'done')).toBe(false);
  });

  it('vista previa: un puerto a la vez, fuera de los del sistema, y apagarla', async () => {
    expect(await workspacePreview('fake-ws-prev')).toBeNull();
    await expect(setWorkspacePreview('fake-ws-prev', 80)).rejects.toThrow('invalid_input');
    expect(await setWorkspacePreview('fake-ws-prev', 3000)).toMatchObject({ port: 3000 });
    expect(await setWorkspacePreview('fake-ws-prev', 5173)).toMatchObject({ port: 5173 });
    expect((await workspacePreview('fake-ws-prev'))?.port).toBe(5173);
    expect(await setWorkspacePreview('fake-ws-prev', null)).toBeNull();
    expect(await workspacePreview('fake-ws-prev')).toBeNull();
    const layout = parseLayout({ root: { type: 'leaf', id: 'pone', tabs: [{ id: 'vone', kind: 'preview' }], active: 'vone' }, focus: 'pone' });
    expect(layout && allTabs(layout).map((x) => x.kind)).toEqual(['preview']);
    // Una pestaña de agente que retoma una sesión guarda su id; uno inválido se descarta.
    const sid = '0f8fad5b-d9cb-469f-a165-70867728950e';
    const resumed = parseLayout({ root: { type: 'leaf', id: 'pone', tabs: [{ id: 'aone', kind: 'agent', resume: sid }, { id: 'atwo', kind: 'agent', resume: '../x' }], active: 'aone' }, focus: 'pone' });
    expect(resumed && allTabs(resumed)).toEqual([{ id: 'aone', kind: 'agent', resume: sid }, { id: 'atwo', kind: 'agent' }]);
    expect(tab('preview').id).toMatch(/^v/);
  });
});
