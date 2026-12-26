// @vitest-environment happy-dom
import { createElement, Fragment } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

const { MessageMenu } = await import('@/components/groups/wa/Menu');

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

/** El ⋯ de un chat y, al lado, algo que se puede clickear (la foto de alguien). */
function setup() {
  const onSelect = vi.fn();
  const behind = vi.fn();
  render(
    createElement(
      Fragment,
      null,
      createElement(MessageMenu, { label: 'more', items: [{ key: 'info', label: 'Info', onSelect }] }),
      createElement('button', { type: 'button', 'data-testid': 'behind', onClick: behind }, 'avatar'),
    ),
  );
  return { onSelect, behind, trigger: screen.getByRole('button', { name: 'more' }), other: screen.getByTestId('behind') };
}

/** Un clic de mouse de verdad: pointerdown, y después el click en el mismo lugar. */
function realClick(el: Element, button = 0) {
  fireEvent.pointerDown(el, { button });
  if (button === 0) fireEvent.click(el, { button });
}

describe('MessageMenu: el clic afuera solo cierra el menú, como en WhatsApp Web (Lines e Inbox)', () => {
  it('con el menú abierto, el clic en lo de abajo cierra el menú y no lo activa', () => {
    const { behind, trigger, other } = setup();
    fireEvent.click(trigger);
    expect(screen.getByRole('menu')).toBeTruthy();
    act(() => realClick(other));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(behind).not.toHaveBeenCalled();
  });

  it('con el menú cerrado, el siguiente clic funciona', () => {
    const { behind, trigger, other } = setup();
    fireEvent.click(trigger);
    act(() => realClick(other));
    act(() => realClick(other));
    expect(behind).toHaveBeenCalledTimes(1);
  });

  it('un clic afuera que no termina en click (se soltó en otro lado) no se come el próximo', () => {
    vi.useFakeTimers();
    const { behind, trigger, other } = setup();
    fireEvent.click(trigger);
    act(() => {
      fireEvent.pointerDown(document.body, { button: 0 });
    });
    expect(screen.queryByRole('menu')).toBeNull();
    act(() => vi.advanceTimersByTime(10));
    act(() => realClick(other));
    expect(behind).toHaveBeenCalledTimes(1);
  });

  it('el clic derecho afuera cierra el menú sin comerse el clic siguiente', () => {
    const { behind, trigger, other } = setup();
    fireEvent.click(trigger);
    act(() => realClick(other, 2));
    expect(screen.queryByRole('menu')).toBeNull();
    act(() => realClick(other));
    expect(behind).toHaveBeenCalledTimes(1);
  });

  it('un clic en lo que abre otro overlay cierra el menú y abre el otro de una (uno cierra al otro)', () => {
    const opener = vi.fn();
    const { trigger } = setup();
    render(createElement('button', { type: 'button', 'aria-haspopup': 'menu', 'data-testid': 'other-menu', onClick: opener }, 'attach'));
    fireEvent.click(trigger);
    act(() => realClick(screen.getByTestId('other-menu')));
    expect(screen.queryByRole('menu')).toBeNull();
    expect(opener).toHaveBeenCalledTimes(1);
  });

  it('elegir una opción del menú sigue funcionando', () => {
    const { onSelect, trigger } = setup();
    fireEvent.click(trigger);
    const item = screen.getByRole('menuitem');
    act(() => realClick(item));
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});
