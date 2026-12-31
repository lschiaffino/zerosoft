// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { keepPipPlaying, pipSupported } from '@/components/groups/wa/pip';

/** El navegador de prueba no tiene imagen en imagen: se simula qué video está en la ventanita. */
function inPip(el: Element | null) {
  Object.defineProperty(document, 'pictureInPictureElement', { configurable: true, get: () => el });
}

afterEach(() => {
  inPip(null);
  document.body.replaceChildren();
});

describe('imagen en imagen del visor', () => {
  it('sin la API no hay botón', () => {
    Object.defineProperty(document, 'pictureInPictureEnabled', { configurable: true, value: undefined });
    expect(pipSupported()).toBe(false);
    Object.defineProperty(document, 'pictureInPictureEnabled', { configurable: true, value: true });
    expect(pipSupported()).toBe(true);
  });

  it('un video que no está en la ventanita se queda donde está', () => {
    const viewer = document.createElement('div');
    const video = document.createElement('video');
    viewer.append(video);
    document.body.append(viewer);
    expect(keepPipPlaying(video)).toBe(false);
    expect(keepPipPlaying(null)).toBe(false);
    expect(video.parentElement).toBe(viewer);
  });

  it('el de la ventanita se muda al body (sobrevive al visor) y al cerrarla se para y se va', () => {
    const viewer = document.createElement('div');
    const video = document.createElement('video');
    const pause = vi.fn();
    video.pause = pause;
    viewer.append(video);
    document.body.append(viewer);
    inPip(video);
    expect(keepPipPlaying(video)).toBe(true);
    viewer.remove();
    const host = document.querySelector('[data-testid="wa-pip-host"]');
    expect(host?.contains(video)).toBe(true);
    expect(host?.getAttribute('aria-hidden')).toBe('true');
    // Otro video después usa el mismo contenedor.
    const next = document.createElement('video');
    document.body.append(next);
    inPip(next);
    keepPipPlaying(next);
    expect(document.querySelectorAll('[data-testid="wa-pip-host"]')).toHaveLength(1);
    video.dispatchEvent(new Event('leavepictureinpicture'));
    expect(pause).toHaveBeenCalledOnce();
    expect(video.isConnected).toBe(false);
    expect(next.isConnected).toBe(true);
  });
});
