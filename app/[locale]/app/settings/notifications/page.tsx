import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { Link } from '@/i18n/navigation';
import { realUserId, requireUser } from '@/lib/session';
import { settingsSectionMetadata } from '@/lib/settings-meta';
import { getEmailPrefs } from '@/lib/lifecycle/prefs';
import { DEFAULT_PREFS } from '@/lib/lifecycle/types';
import FormSection from '@/components/ui/FormSection';
import EmailPreferences from '@/components/settings/EmailPreferences';
import DailyBriefEmail from '@/components/settings/DailyBriefEmail';
import { briefCardOn, briefEmailOn } from '@/lib/daily-brief';
import TrackUpdatesEmail from '@/components/settings/TrackUpdatesEmail';
import { pulseDefault, updatesPrefs, workspaceKey } from '@/lib/track-updates-email';
import { userCanUseApp } from '@/lib/workspace';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  return settingsSectionMetadata(locale, 'notifications');
}

/** Ajustes › Avisos: los emails de zerosoft (por categoría) y los avisos propios de cada app. */
export default async function NotificationsSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'settings.emailPrefs' });
  const prefs = await getEmailPrefs(realUserId(user)).catch(() => ({ ...DEFAULT_PREFS, optedOut: [] }));
  const brief = await briefEmailOn(realUserId(user)).catch(() => false);
  const briefCard = await briefCardOn(realUserId(user)).catch(() => false);
  const saved = await updatesPrefs(realUserId(user)).catch(() => ({ frequency: 'off' as const, inbox: true, email: true }));
  const updates = { frequency: saved.frequency, inbox: saved.inbox, email: saved.email };
  // La frecuencia por defecto del workspace en el que está (la elige un admin en los ajustes de Track).
  const updatesDefault = await pulseDefault(workspaceKey({ teamId: user.team?.id ?? null, ownerId: user.id })).catch(() => 'off' as const);
  // Links a los avisos propios de cada app: solo las que la persona usa (sin ninguna, no hay sección).
  const appLinks = {
    track: userCanUseApp(user, 'track'),
    crm: userCanUseApp(user, 'crm'),
    crew: userCanUseApp(user, 'crew') && user.role !== 'guest',
  };
  return (
    <div className="st-stack">
      <EmailPreferences initial={prefs} />
      {/* El resumen del día de Lines e Inbox por email y, bajo Avanzado, la tarjeta "Hoy" (lib/daily-brief.ts). */}
      <DailyBriefEmail initial={brief} initialCard={briefCard} />
      {/* El resumen de updates de Track, en la bandeja y por email (lib/track-updates-email.ts): con Track, o si quedó prendido (para apagarlo). */}
      {(userCanUseApp(user, 'track') || (updates.frequency !== 'off' && updates.frequency !== 'default')) && (
        <TrackUpdatesEmail initial={updates} workspaceDefault={updatesDefault} />
      )}
      {(appLinks.track || appLinks.crm || appLinks.crew) && (
      <FormSection setting="notifications-apps" title={t('appsTitle')} description={t('appsDesc')}>
        <ul className="st-links">
          {appLinks.track && (
            <li>
              <Link href="/app/track/settings?tab=notifications" className="st-link" prefetch={false} data-testid="notifications-track-link">
                {t('track')}
              </Link>
            </li>
          )}
          {appLinks.crm && (
            <li>
              <Link href="/app/crm/settings?tab=notifications" className="st-link" prefetch={false} data-testid="notifications-crm-link">
                {t('crm')}
              </Link>
            </li>
          )}
          {appLinks.crew && (
            <li>
              <Link href="/app/crew/settings" className="st-link" prefetch={false} data-testid="notifications-crew-link">
                {t('crew')}
              </Link>
            </li>
          )}
        </ul>
      </FormSection>
      )}
    </div>
  );
}
