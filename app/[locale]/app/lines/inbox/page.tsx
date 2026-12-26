import { getTranslations } from 'next-intl/server';
import WaShortcutList from '@/components/groups/wa/WaShortcutList';
import LinesFirstUp from '@/components/groups/LinesFirstUp';
import { getCurrentUser } from '@/lib/session';

export const dynamic = 'force-dynamic';

/** Sin chat elegido: lo primero (los tres chats que más te esperan) y cómo moverse con el teclado. En mobile se ve solo la lista. */
export default async function GroupsInboxPage(props: { params: Promise<{ locale: string }> }) {
  const { locale } = await props.params;
  const [t, user] = await Promise.all([getTranslations({ locale, namespace: 'groups' }), getCurrentUser()]);
  const me = user ? (user.actingUser?.id ?? user.id) : '';
  const keys: Array<[string[], string]> = [
    [['J', 'K'], t('inbox.keysNav')],
    [['/'], t('inbox.keysSearch')],
    [['R'], t('inbox.keysReply')],
    [['N'], t('inbox.keysNote')],
    [['E'], t('inbox.keysClose')],
    [['A'], t('inbox.keysAssign')],
    [['T'], t('inbox.keysTicket')],
    [['U'], t('inbox.keysUnread')],
    [['P'], t('inbox.keysPin')],
    [['L'], t('inbox.keysTranslate')],
    [['X'], t('inbox.keysSelect')],
    [['⌘', 'K'], t('inbox.keysSearchAll')],
  ];
  return (
    <section className="gr-thread gr-thread-idle" aria-label={t('inbox.pickTitle')}>
      <div className="gr-idle">
        <h2 className="gr-idle-title">{t('inbox.pickTitle')}</h2>
        {me && <LinesFirstUp me={me} />}
        <dl className="gr-keys">
          {keys.map(([k, label]) => (
            <div key={label}>
              <dt>
                {k.map((x) => (
                  <kbd key={x} className="kbd">
                    {x}
                  </kbd>
                ))}
              </dt>
              <dd>{label}</dd>
            </div>
          ))}
        </dl>
        <WaShortcutList />
      </div>
    </section>
  );
}
