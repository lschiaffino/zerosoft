import type { Metadata } from 'next';
import { getTranslations } from 'next-intl/server';
import { requireUser } from '@/lib/session';
import { roleAtLeast } from '@/lib/teams';
import { inboundDomain } from '@/lib/chat-email';
import { Link } from '@/i18n/navigation';
import { PRODUCT_SETTINGS_SHORTCUTS } from '@/lib/product-settings';
import { ProductSettingsShell } from '@/components/app/ProductSettingsShell';
import FormSection from '@/components/ui/FormSection';
import { NotesAdminPanel, NotesDefaultNotebookPanel, NotesEmailPanel } from '@/components/notes/NotesSettingsPanels';
import { listNotebooks, noteOwner } from '@/lib/notes';
import { getDefaultNotebookId } from '@/lib/notes-prefs';

export const dynamic = 'force-dynamic';

export async function generateMetadata(props: { params: Promise<{ locale: string }> }): Promise<Metadata> {
  const { locale } = await props.params;
  const t = await getTranslations({ locale, namespace: 'settings.products' });
  return { title: t('title', { app: 'Notes' }) };
}

/** Ajustes de Notes: libreta por defecto, email a nota, atajos y, para admins, la consola del equipo. */
export default async function NotesSettingsPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const user = await requireUser(locale);
  const t = await getTranslations({ locale, namespace: 'settings.products' });
  const tNotes = await getTranslations({ locale, namespace: 'notes' });
  const admin = roleAtLeast(user.role, 'admin');
  const owner = noteOwner(user);
  const [notebooks, defaultNotebookId] = await Promise.all([listNotebooks(owner), getDefaultNotebookId(owner)]);
  return (
    <ProductSettingsShell locale={locale} product="notes" tabs={[{ key: 'general', label: t('general') }]}>
      <div className="st-stack">
        <FormSection setting="notes-default-notebook" title={tNotes('defaultNotebook.title')}>
          <NotesDefaultNotebookPanel notebooks={notebooks.map(({ id, name, stack }) => ({ id, name, stack: stack ?? null }))} initial={defaultNotebookId} />
        </FormSection>
        {/* Sin dominio de entrada no hay nada que la persona pueda hacer: no se ofrece. */}
        {inboundDomain() && (
          <FormSection setting="notes-email" title={tNotes('email.title')}>
            <NotesEmailPanel />
          </FormSection>
        )}
        {admin && (
          <FormSection setting="notes-admin" title={tNotes('admin.title')}>
            <NotesAdminPanel selfId={user.actingUser?.id ?? user.id} />
          </FormSection>
        )}
        <FormSection title={t('shortcuts')}>
          <ul className="st-links">
            {PRODUCT_SETTINGS_SHORTCUTS.notes.map((s) => (
              <li key={s.href}>
                <Link href={s.href} className="st-link">
                  {t(`links.${s.label}`)}
                </Link>
              </li>
            ))}
          </ul>
        </FormSection>
      </div>
    </ProductSettingsShell>
  );
}
