import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { userCanUseApp } from '@/lib/workspace';
import { listApiKeys } from '@/lib/api-auth';
import { appOrigin } from '@/lib/docs-site-base';
import { listRelayMessages, listRelayNumbers, relayActorOf } from '@/lib/relay/core';
import MinimalProductSettings from '@/components/app/ProductSettingsShell';
import RelayOverview from '@/components/relay/RelayOverview';
import RelayKeys from '@/components/relay/RelayKeys';
import RelayPlayground from '@/components/relay/RelayPlayground';
import RelayWebhooks from '@/components/relay/RelayWebhooks';
import RelayLogs from '@/components/relay/RelayLogs';

export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ locale: string; zs?: string[] }> };

const TITLES: Record<string, string> = { keys: 'nav.keys', playground: 'nav.playground', webhooks: 'nav.webhooks', logs: 'nav.logs', settings: 'nav.settings' };

export async function generateMetadata(props: Props): Promise<Metadata> {
  const { locale, zs = [] } = await props.params;
  const t = await getTranslations({ locale, namespace: 'relay' });
  return { title: `${t(TITLES[zs[0] ?? ''] ?? 'nav.overview')} · Relay` };
}

/**
 * Relay en una sola ruta (presupuesto de rutas): /app/relay (números y ejemplos), /app/relay/keys,
 * /app/relay/playground, /app/relay/webhooks, /app/relay/logs y /app/relay/settings.
 */
export default async function RelayPage(props: Props) {
  const { locale, zs = [] } = await props.params;
  setRequestLocale(locale);
  const user = await requireUser(locale);
  const actor = userCanUseApp(user, 'relay') ? relayActorOf(user) : null;
  // Un guest no entra: ni números, ni keys, ni mensajes.
  if (!actor) notFound();
  const [section] = zs;

  switch (section) {
    case undefined:
      return <RelayOverview numbers={await listRelayNumbers(actor)} origin={appOrigin()} admin={actor.admin} lines={actor.lines} />;
    case 'keys':
      // Las keys las manejan dueños y admins: a un member no se le manda ninguna.
      return <RelayKeys keys={actor.admin ? await listApiKeys(actor.ws) : null} />;
    case 'playground':
      return <RelayPlayground numbers={await listRelayNumbers(actor)} origin={appOrigin()} lines={actor.lines} />;
    case 'webhooks':
      return <RelayWebhooks admin={actor.admin} />;
    case 'logs': {
      const [numbers, messages] = await Promise.all([listRelayNumbers(actor), listRelayMessages(actor)]);
      return <RelayLogs numbers={numbers} initial={messages} lines={actor.lines} />;
    }
    case 'settings':
      return <MinimalProductSettings locale={locale} product="relay" />;
    default:
      notFound();
  }
}
