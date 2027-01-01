#!/usr/bin/env node
// Aplica en la rama actual el catálogo del MCP que regeneró el CI, sin correr scripts/mcp-catalog.mjs
// (pide ~6 GB de heap). Cuando el job "check" encuentra el catálogo desactualizado sube el diff como
// artefacto "mcp-catalog-patch"; esto busca la corrida de CI del commit actual, lo baja y lo aplica.
//
//   node scripts/mcp-catalog-apply.mjs [run-id]
//
// El parche sale del commit de merge del PR con main: si main cambió lib/mcp después, primero traé main
// a la rama (merge o update-branch), esperá la corrida nueva y aplicá el parche de esa.
// Después: git add lib/mcp && git commit.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { encoding: 'utf8', ...opts }).trim();

let runId = process.argv[2];
if (!runId) {
  const branch = run('git', ['rev-parse', '--abbrev-ref', 'HEAD']);
  const head = run('git', ['rev-parse', 'HEAD']);
  const runs = JSON.parse(
    run('gh', ['run', 'list', '--workflow', 'CI', '--branch', branch, '--limit', '30',
      '--json', 'databaseId,headSha,status,conclusion,event']),
  );
  const mine = runs.filter((r) => r.headSha === head && r.event === 'pull_request');
  if (mine.length === 0) {
    console.error(`No CI run for ${head.slice(0, 9)} on ${branch}. Push the branch (or pass a run id) first.`);
    process.exit(1);
  }
  const done = mine.find((r) => r.status === 'completed');
  if (!done) {
    console.error(`The CI run for ${head.slice(0, 9)} is still going (${mine[0].databaseId}); try again when "check" ends.`);
    process.exit(1);
  }
  runId = String(done.databaseId);
}

const dir = mkdtempSync(join(tmpdir(), 'mcp-catalog-'));
try {
  try {
    run('gh', ['run', 'download', runId, '--name', 'mcp-catalog-patch', '--dir', dir], { stdio: 'pipe' });
  } catch {
    console.error(`Run ${runId} has no mcp-catalog-patch artifact: the catalog was up to date, or "check" failed before it.`);
    process.exit(1);
  }
  const patch = join(dir, 'mcp-catalog.patch');
  if (!existsSync(patch)) {
    console.error('The artifact has no mcp-catalog.patch.');
    process.exit(1);
  }
  try {
    run('git', ['apply', '--whitespace=nowarn', patch], { stdio: 'pipe' });
  } catch {
    // El parche es contra el merge con main: con las bases de main a mano, --3way resuelve lo que se movió.
    run('git', ['fetch', '--quiet', 'origin', 'main'], { stdio: 'pipe' });
    try {
      run('git', ['apply', '--3way', '--whitespace=nowarn', patch], { stdio: 'pipe' });
    } catch (err) {
      console.error(String(err.stderr || err.message));
      console.error('The patch does not apply: bring main into the branch, wait for the new CI run and try again.');
      process.exit(1);
    }
  }
  console.log(run('git', ['status', '--short', '--', 'lib/mcp']));
  console.log('Applied. Now: git add lib/mcp && git commit');
} finally {
  rmSync(dir, { recursive: true, force: true });
}
