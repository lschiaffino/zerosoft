import { describe, expect, it } from 'vitest';
import en from '@/messages/en/crew.json';
import { FIX_HREF, failureHelp } from '@/lib/crew/failure';

describe('failureHelp', () => {
  it('lo pasajero solo se vuelve a intentar', () => {
    for (const code of ['sandbox_error', 'sandbox_gone', 'timeout', 'github_error', 'github_rate_limited', 'clone_failed', 'restore_failed', 'agent_install_failed']) {
      expect(failureHelp(code)).toEqual({ retry: true, fix: null });
    }
  });

  it('lo de configuración dice dónde se arregla y deja reintentar después', () => {
    expect(failureHelp('setup_failed')).toEqual({ retry: true, fix: 'envs' });
    expect(failureHelp('spend_limit_reached')).toEqual({ retry: true, fix: 'spend' });
    expect(failureHelp('runner_not_configured')).toEqual({ retry: true, fix: 'keys' });
    expect(failureHelp('github_unauthorized')).toEqual({ retry: true, fix: 'github' });
    expect(failureHelp('github_no_write')).toEqual({ retry: true, fix: 'github' });
    expect(failureHelp('repo_not_connected')).toEqual({ retry: true, fix: 'github' });
  });

  it('el agente que falló manda a la terminal; los cambios demasiado grandes no se reintentan', () => {
    expect(failureHelp('agent_failed')).toEqual({ retry: true, fix: 'terminal' });
    expect(failureHelp('changes_too_large')).toEqual({ retry: false, fix: 'changes' });
  });

  it('un código que no conoce se puede reintentar, sin arreglo', () => {
    expect(failureHelp('')).toEqual({ retry: true, fix: null });
    expect(failureHelp('something_new')).toEqual({ retry: true, fix: null });
  });

  it('cada arreglo con link va a una sección que existe y cada código con arreglo tiene texto', () => {
    expect(Object.values(FIX_HREF).every((h) => h!.startsWith('/app/'))).toBe(true);
    const errors = en.errors as Record<string, string>;
    for (const code of ['setup_failed', 'spend_limit_reached', 'runner_not_configured', 'github_unauthorized', 'agent_failed', 'changes_too_large']) {
      expect(errors[code], code).toBeTruthy();
    }
  });
});
