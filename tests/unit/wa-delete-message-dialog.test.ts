// @vitest-environment happy-dom
import { createElement } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';

// next-intl devuelve la clave: el test mira qué botones hay, no el texto.
vi.mock('next-intl', () => ({ useTranslations: () => (key: string) => key }));

const { default: DeleteMessageDialog } = await import('@/components/groups/wa/DeleteMessageDialog');

afterEach(cleanup);

function open(props: { forMe: boolean; forEveryone: boolean }) {
  const calls = { forMe: vi.fn(), forEveryone: vi.fn(), cancel: vi.fn() };
  render(createElement(DeleteMessageDialog, { open: true, ...props, onForMe: calls.forMe, onForEveryone: calls.forEveryone, onCancel: calls.cancel }));
  return calls;
}

describe('DeleteMessageDialog (el "Borrar" de WhatsApp Web, Lines e Inbox)', () => {
  it('mensaje propio a tiempo: para todos, para mí y cancelar', () => {
    const calls = open({ forMe: true, forEveryone: true });
    expect(screen.getByTestId('delete-message-for-everyone')).toBeTruthy();
    fireEvent.click(screen.getByTestId('delete-message-for-me'));
    expect(calls.forMe).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByTestId('delete-message-for-everyone'));
    expect(calls.forEveryone).toHaveBeenCalledTimes(1);
  });

  it('mensaje recibido: solo para mí, nunca para todos', () => {
    open({ forMe: true, forEveryone: false });
    expect(screen.queryByTestId('delete-message-for-everyone')).toBeNull();
    expect(screen.getByTestId('delete-message-for-me')).toBeTruthy();
  });

  it('el foco arranca en Cancelar y cancelar no borra', () => {
    const calls = open({ forMe: true, forEveryone: true });
    const cancel = screen.getByTestId('delete-message-cancel');
    expect(document.activeElement).toBe(cancel);
    fireEvent.click(cancel);
    expect(calls.cancel).toHaveBeenCalledTimes(1);
    expect(calls.forMe).not.toHaveBeenCalled();
    expect(calls.forEveryone).not.toHaveBeenCalled();
  });

  it('el título y los botones tienen texto en en, es y pt', async () => {
    for (const locale of ['en', 'es', 'pt']) {
      const msgs = (await import(`../../messages/${locale}/groups.json`)).default as { wa: { deleteMessage: Record<string, string> } };
      for (const key of ['action', 'title', 'forMe', 'forEveryone', 'cancel']) expect(msgs.wa.deleteMessage[key], `${locale}.${key}`).toBeTruthy();
    }
  });
});
