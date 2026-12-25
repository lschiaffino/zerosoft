import type { ReactNode } from 'react';
import ClientMessages from '@/components/i18n/ClientMessages';
import { requireUser } from '@/lib/session';
import '@xterm/xterm/css/xterm.css';
import '@/styles/crew.css';

/** Crew: tareas de agentes de código en paralelo y ajustes. */
export default async function CrewLayout(props: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  await requireUser(locale);
  return (
    <ClientMessages locale={locale} namespaces={['crew']}>
      {props.children}
    </ClientMessages>
  );
}
