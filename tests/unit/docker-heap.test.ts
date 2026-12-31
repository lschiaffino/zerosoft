/**
 * El build de Next dentro de la imagen de Docker tiene el mismo heap que el job build de CI. El de Docker
 * quedó en 6 GB cuando el de CI pasó a 10 y el job docker de main se cortaba sin memoria.
 */
import { describe, expect, it } from 'vitest';
import fs from 'node:fs';

describe('heap del build de la imagen de Docker', () => {
  it('no es menor que el del job build de CI', () => {
    const dockerfile = fs.readFileSync('Dockerfile', 'utf8');
    const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
    const docker = Number(/^ARG NODE_HEAP_MB=(\d+)$/m.exec(dockerfile)?.[1]);
    expect(dockerfile).toMatch(/^RUN .*NODE_OPTIONS=--max-old-space-size=\$\{NODE_HEAP_MB\} .*npm run build/m);
    const buildJob = ci.slice(ci.indexOf('\n  build:'), ci.indexOf('\n  e2e:'));
    const build = Number(/max-old-space-size=(\d+)/.exec(buildJob)?.[1]);
    expect(build).toBeGreaterThan(0);
    expect(docker).toBeGreaterThanOrEqual(build);
  });

  it('el job docker del CI no repite typecheck ni lint; la imagen self-host sí los corre', () => {
    const dockerfile = fs.readFileSync('Dockerfile', 'utf8');
    const ci = fs.readFileSync('.github/workflows/ci.yml', 'utf8');
    expect(dockerfile).toMatch(/^ARG NEXT_SKIP_BUILD_CHECKS=$/m);
    expect(dockerfile).toMatch(/^RUN NEXT_SKIP_BUILD_CHECKS=\$\{NEXT_SKIP_BUILD_CHECKS\} .*npm run build/m);
    const dockerJob = ci.slice(ci.indexOf('\n  docker:'), ci.indexOf('\n  e2e-quarantine:'));
    expect(dockerJob).toMatch(/docker build --build-arg NEXT_SKIP_BUILD_CHECKS=1 /);
  });
});
