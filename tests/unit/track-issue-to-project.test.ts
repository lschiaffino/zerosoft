import { describe, expect, it } from 'vitest';
import { planDatesFromIssue, planNameFromIssue, planPayloadFromIssue } from '@/lib/track-issue-to-project';

describe('convert issue to project', () => {
  it('keeps valid dates in order and drops a start after the due date', () => {
    expect(planDatesFromIssue('2027-02-01', '2027-03-15')).toEqual({ startDate: '2027-02-01', targetDate: '2027-03-15' });
    expect(planDatesFromIssue('2027-02-01T10:00:00.000Z', null)).toEqual({ startDate: '2027-02-01', targetDate: null });
    expect(planDatesFromIssue('2027-04-01', '2027-03-15')).toEqual({ startDate: null, targetDate: '2027-03-15' });
    expect(planDatesFromIssue('soon', '')).toEqual({ startDate: null, targetDate: null });
  });

  it('turns the title into a one-line name of at most 200 characters', () => {
    expect(planNameFromIssue('  Checkout\n redesign  ')).toBe('Checkout redesign');
    const long = planNameFromIssue('x'.repeat(500));
    expect(long).toHaveLength(200);
    expect(long.endsWith('…')).toBe(true);
  });

  it('carries description, priority, assignee as lead and the team', () => {
    const payload = planPayloadFromIssue({
      title: 'Checkout redesign',
      description: JSON.stringify([{ type: 'text', text: 'Rebuild the checkout.' }]),
      priority: 'high',
      assignee_id: 'user-1',
      project_id: 'team-1',
      start_date: null,
      due_date: '2027-03-15',
    });
    expect(payload).toMatchObject({
      name: 'Checkout redesign',
      description: 'Rebuild the checkout.',
      status: 'planned',
      priority: 'high',
      leadId: 'user-1',
      leadTeamId: 'team-1',
      teamIds: ['team-1'],
      startDate: null,
      targetDate: '2027-03-15',
    });
  });
});
