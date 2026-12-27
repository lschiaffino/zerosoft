import { describe, expect, it } from 'vitest';
import { buildChecksConfig } from '../../next.config.mjs';

describe('next.config: typecheck y lint dentro de next build', () => {
  it('en Vercel no se repiten (los corre el CI antes de que algo entre a main)', () => {
    expect(buildChecksConfig({ VERCEL: '1' })).toEqual({ eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } });
  });

  it('en el job build del CI tampoco (los corre el job check)', () => {
    expect(buildChecksConfig({ CI: 'true', NEXT_SKIP_BUILD_CHECKS: '1' })).toEqual({ eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } });
  });

  it('fuera de eso (local, Docker, self-host) se siguen corriendo', () => {
    expect(buildChecksConfig({})).toEqual({});
    expect(buildChecksConfig({ CI: 'true' })).toEqual({});
    expect(buildChecksConfig({ VERCEL: '0' })).toEqual({});
    expect(buildChecksConfig({ NEXT_SKIP_BUILD_CHECKS: '0' })).toEqual({});
  });
});
