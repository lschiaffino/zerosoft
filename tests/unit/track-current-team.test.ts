import { afterEach, describe, expect, it, vi } from 'vitest';
import { getCurrentTrackTeam, setCurrentTrackTeam, subscribeCurrentTrackTeam } from '@/lib/track-current-team';

/** El team abierto en Track que lee ⌘K: lo publica el sidebar y se borra al salir. */
describe('Track: team abierto para ⌘K', () => {
  afterEach(() => setCurrentTrackTeam(null));

  it('arranca sin team, avisa a quien escucha al cambiar y no avisa si es el mismo', () => {
    expect(getCurrentTrackTeam()).toBeNull();
    const heard = vi.fn();
    const stop = subscribeCurrentTrackTeam(heard);
    const web = { id: 'p1', name: 'Web', href: '/app/track/team/WEB' };
    setCurrentTrackTeam(web);
    expect(getCurrentTrackTeam()).toEqual(web);
    expect(heard).toHaveBeenCalledTimes(1);
    // El mismo team otra vez (otro render del sidebar): la paleta no se vuelve a dibujar.
    const same = getCurrentTrackTeam();
    setCurrentTrackTeam({ ...web });
    expect(getCurrentTrackTeam()).toBe(same);
    expect(heard).toHaveBeenCalledTimes(1);
    // Renombrado: sí.
    setCurrentTrackTeam({ ...web, name: 'Website' });
    expect(getCurrentTrackTeam()?.name).toBe('Website');
    expect(heard).toHaveBeenCalledTimes(2);
    setCurrentTrackTeam(null);
    expect(getCurrentTrackTeam()).toBeNull();
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
    setCurrentTrackTeam(web);
    expect(heard).toHaveBeenCalledTimes(3);
  });
});
