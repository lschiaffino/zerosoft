'use client';

import { useTranslations } from 'next-intl';
import InstantRepliesView from './InstantRepliesView';

type Props = Omit<Parameters<typeof InstantRepliesView>[0], 'scope' | 'labels'>;

/** Inbox: respuestas rápidas (Instant Reply) con las frases de Inbox. La lógica está en InstantRepliesView. */
export default function InstantReplies(props: Props) {
  const t = useTranslations('inbox.quickReplies');
  return <InstantRepliesView {...props} scope="inbox" labels={{ label: t('label'), loading: t('loading'), pickHint: t('pickHint'), error: t('error'), retry: t('retry') }} />;
}
