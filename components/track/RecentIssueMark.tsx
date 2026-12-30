'use client';

import { useEffect } from 'react';
import { rememberRecent } from './recentIssues';

/** Al abrir un issue (página o panel) lo anota como visto hace poco (en la cola que se sube en tandas). No dibuja nada. */
export default function RecentIssueMark({ userId, issueId }: { userId: string; issueId: string }) {
  useEffect(() => {
    rememberRecent(userId, issueId);
  }, [userId, issueId]);
  return null;
}
