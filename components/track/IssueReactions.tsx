'use client';

import { useMemo, useState } from 'react';
import { useTranslations } from 'next-intl';
import type { IssueReaction } from '@/lib/track-ux';
import { Popover } from './InlineEditors';
import TrackIcon from './TrackIcon';
import { REACTIONS } from './IssueActivityTimeline';

/**
 * Reacciones con emoji en el issue mismo, debajo de la descripción como en Linear: las que ya tiene (cada una con
 * quiénes reaccionaron; la propia marcada, y un clic la saca o la pone) y el botón para agregar una. Optimista: se
 * ve al instante y se corrige con la respuesta de POST /api/track/issues/<id>/reactions.
 */
export default function IssueReactions({
  issueId,
  userId,
  initial,
}: {
  issueId: string;
  userId: string;
  initial: IssueReaction[];
}) {
  const tt = useTranslations('track.ux.thread');
  const [reactions, setReactions] = useState(initial);
  const [error, setError] = useState(false);

  const groups = useMemo(() => {
    const map = new Map<string, IssueReaction[]>();
    for (const r of reactions) map.set(r.emoji, [...(map.get(r.emoji) ?? []), r]);
    return Array.from(map.entries());
  }, [reactions]);

  async function react(emoji: string) {
    const before = reactions;
    const mine = before.some((r) => r.emoji === emoji && r.user_id === userId);
    setError(false);
    setReactions(mine ? before.filter((r) => !(r.emoji === emoji && r.user_id === userId)) : [...before, { emoji, user_id: userId, user_name: tt('you') }]);
    const res = await fetch(`/api/track/issues/${issueId}/reactions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ emoji }),
    }).catch(() => null);
    if (!res?.ok) {
      setReactions(before);
      setError(true);
      return;
    }
    setReactions(((await res.json()) as { reactions: IssueReaction[] }).reactions);
  }

  return (
    <>
      {groups.length > 0 && (
        <div className="track-reactions track-issue-reactions" role="group" aria-label={tt('reactions')} data-testid="track-issue-reactions">
          {groups.map(([emoji, list]) => {
            const mine = list.some((r) => r.user_id === userId);
            const who = list.map((r) => (r.user_id === userId ? tt('you') : (r.user_name ?? '?'))).join(', ');
            return (
              <button
                key={emoji}
                type="button"
                className={`track-reaction${mine ? ' is-mine' : ''}`}
                aria-pressed={mine}
                title={who}
                aria-label={tt('reactionLabel', { emoji, count: list.length, who })}
                onClick={() => void react(emoji)}
                data-testid="track-issue-reaction"
                data-emoji={emoji}
              >
                <span aria-hidden>{emoji}</span>
                <span className="track-reaction-count">{list.length}</span>
              </button>
            );
          })}
        </div>
      )}
      <Popover
        ariaLabel={tt('addReaction')}
        className="track-tool is-icon"
        width={232}
        testId="track-issue-react"
        trigger={<TrackIcon name="smile" size={14} />}
      >
        {(close) => (
          <div className="track-emoji-grid">
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                role="menuitem"
                className="track-emoji"
                aria-label={emoji}
                data-testid="track-issue-react-emoji"
                onClick={() => {
                  close();
                  void react(emoji);
                }}
              >
                {emoji}
              </button>
            ))}
          </div>
        )}
      </Popover>
      {error && (
        <span className="ui-error" role="alert" data-testid="track-issue-reaction-error">
          {tt('reactError')}
        </span>
      )}
    </>
  );
}
