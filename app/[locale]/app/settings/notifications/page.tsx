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
import { briefEmailOn } from '@/lib/daily-brief';
import TrackUpdatesEmail from '@/components/settings/TrackUpdatesEmail';
import { updatesPrefs } from '@/lib/track-updates-email';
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
  const updates = await updatesPrefs(realUserId(user)).catch(() => ({ frequency: 'off' as const, inbox: true, email: true }));
  return (
    <div className="st-stack">
      <EmailPreferences initial={prefs} />
      {/* El resumen del día de Lines e Inbox por email (lib/daily-brief.ts). */}
      <DailyBriefEmail initial={brief} />
      {/* El resumen de updates de Track, en la bandeja y por email (lib/track-updates-email.ts): con Track, o si quedó prendido (para apagarlo). */}
      {(userCanUseApp(user, 'track') || updates.frequency !== 'off') && <TrackUpdatesEmail initial={updates} />}
      <FormSection setting="notifications-apps" title={t('appsTitle')} description={t('appsDesc')}>
        <ul className="st-links">
          <li>
            <Link href="/app/track/settings?tab=notifications" className="st-link" prefetch={false}>
              {t('track')}
            </Link>
          </li>
        </ul>
      </FormSection>
    </div>
  );
}
