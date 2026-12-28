'use client';

import { useEffect, useState, type ComponentType } from 'react';
import { useTranslations } from 'next-intl';
import EmptyState from '@/components/ui/EmptyState';
import ChatLockGate from '@/components/chat-lock/ChatLockGate';
import { cachedChat, loadChat, type ChatPage } from './chat-cache';
import { loadedThread, setLoadedThread } from './thread-loaded';

type Thread = ComponentType<ChatPage>;
let threadLoading: Promise<Thread> | null = null;

/**
 * El código del chat (ChatThread) aparte del de la lista: entrar a la bandeja no lo baja antes de pintar la lista.
 * Se pide cuando el navegador queda libre después de pintarla, o al apoyar el mouse sobre una fila. Si la página ya
 * lo trajo (la de un chat), no se vuelve a bajar.
 */
export function preloadChatThread(): Promise<Thread> {
  const ready = loadedThread();
  if (ready) return Promise.resolve(ready);
  threadLoading ??= import('./ChatThread').then((m) => {
    setLoadedThread(m.default);
    return m.default;
  });
  threadLoading.catch(() => {
    // Sin red para bajar el código: el próximo intento lo vuelve a pedir.
    threadLoading = null;
  });
  return threadLoading;
}

/**
 * Un chat de Lines abierto desde la lista sin pedir la página al servidor (la URL cambia con pushState: atrás,
 * adelante y el link siguen andando). Si ya se vio en esta pestaña aparece en el acto con su última copia y se pone
 * al día cuando llega la nueva (ChatThread suma los mensajes y el estado del chat); si no, el esqueleto de siempre
 * hasta que llega. Lo que llega es lo mismo que arma la página del chat (GET /api/groups/chats/[id]?part=page).
 */
/** `refresh` cambia cuando la página se vuelve a pedir al servidor (router.refresh()): el chat se relee en su lugar. */
export default function ClientChat({ id, refresh = 0 }: { id: string; refresh?: number }) {
  const t = useTranslations('groups');
  const [data, setData] = useState<ChatPage | null>(() => cachedChat(id) ?? null);
  const [problem, setProblem] = useState<'gone' | 'locked' | 'error' | null>(null);
  const [attempt, setAttempt] = useState(0);
  const [Thread, setThread] = useState<Thread | null>(() => loadedThread());
  useEffect(() => {
    if (Thread) return;
    let alive = true;
    preloadChatThread().then(
      (c) => alive && setThread(() => c),
      () => alive && setProblem('error'),
    );
    return () => {
      alive = false;
    };
  }, [Thread, attempt]);

  useEffect(() => {
    let alive = true;
    void loadChat(id).then((res) => {
      if (!alive) return;
      if (res.state === 'ok') {
        setData(res.data);
        setProblem(null);
      } else if (res.state === 'locked') {
        // Bloqueado por quien mira y la carpeta cerrada: el candado en lugar del chat (lib/chat-lock.ts).
        setData(null);
        setProblem('locked');
      } else if (res.state === 'gone') {
        // Borrado o sin acceso: no queda a la vista la copia vieja.
        setData(null);
        setProblem('gone');
      } else setProblem((p) => p ?? 'error');
    });
    return () => {
      alive = false;
    };
  }, [id, attempt, refresh]);

  if (problem === 'locked') {
    return (
      <ChatLockGate
        app="lines"
        backHref="/app/lines/inbox"
        onUnlocked={() => {
          setProblem(null);
          setAttempt((n) => n + 1);
        }}
      />
    );
  }
  if (problem === 'gone') {
    return (
      <section className="gr-thread gr-thread-idle" data-testid="lines-chat-gone">
        <EmptyState title={t('notFound.title')} body={t('notFound.body')} action={{ label: t('notFound.action'), href: '/app/lines/inbox' }} product="groups" />
      </section>
    );
  }
  if (data && Thread) return <Thread key={id} {...data} />;
  if (problem === 'error') {
    return (
      <section className="gr-thread gr-thread-idle" role="alert">
        <div className="gr-idle">
          <p>{t('errors.generic')}</p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => {
              setProblem(null);
              setAttempt((n) => n + 1);
            }}
          >
            {t('common.retry')}
          </button>
        </div>
      </section>
    );
  }
  return (
    <section className="gr-thread gr-thread-loading" role="status" aria-label={t('common.loading')}>
      <div className="ui-loading-stack gr-thread-skeleton">
        <span className="ui-skeleton ui-skeleton-title" />
        {Array.from({ length: 4 }, (_, i) => (
          <span key={i} className="ui-skeleton ui-skeleton-row" />
        ))}
      </div>
    </section>
  );
}
