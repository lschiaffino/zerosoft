import { describe, expect, it } from 'vitest';
import { buildChecksConfig } from '../../next.config.mjs';

describe('next.config: typecheck y lint dentro de next build', () => {
  it('en Vercel no se repiten (los corre el CI antes de que algo entre a main)', () => {
    expect(buildChecksConfig({ VERCEL: '1' })).toEqual({ eslint: { ignoreDuringBuilds: true }, typescript: { ignoreBuildErrors: true } });
  });

  it('fuera de Vercel (CI, local, Docker) se siguen corriendo', () => {
    expect(buildChecksConfig({})).toEqual({});
    expect(buildChecksConfig({ CI: 'true' })).toEqual({});
    expect(buildChecksConfig({ VERCEL: '0' })).toEqual({});
  });
});
