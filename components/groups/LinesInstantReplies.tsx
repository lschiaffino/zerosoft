'use client';

import { useTranslations } from 'next-intl';
import InstantRepliesView from '@/components/inbox/InstantRepliesView';

type Props = Omit<Parameters<typeof InstantRepliesView>[0], 'scope' | 'labels'>;

/** Lines: respuestas rápidas (Instant Reply), las mismas de Inbox con las frases de Lines. */
export default function LinesInstantReplies(props: Props) {
  const t = useTranslations('groups.instantReplies');
  return <InstantRepliesView {...props} scope="lines" labels={{ label: t('label'), loading: t('loading'), pickHint: t('pickHint'), error: t('error'), retry: t('retry') }} />;
}
