import type { ReactNode } from 'react';
import ClientMessages from '@/components/i18n/ClientMessages';
import { requireUser } from '@/lib/session';
import '@/styles/settings.css';
import '@/styles/relay.css';

/** Relay: inicio con los ejemplos, API keys, playground, webhooks, registro de mensajes y ajustes. */
export default async function RelayLayout(props: { children: ReactNode; params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  await requireUser(locale);
  return (
    <ClientMessages locale={locale} namespaces={['relay', 'settings.keys', 'link.common']}>
      {props.children}
    </ClientMessages>
  );
}
