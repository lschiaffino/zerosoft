import { describe, expect, it } from 'vitest';
import { googleCalendarUrl, icsDataUrl, outlookCalendarUrl } from '@/lib/calendar-add-links';

const e = { title: 'Intro, 30 min', start: '2026-12-01T15:00:00.000Z', end: '2026-12-01T15:30:00.000Z', location: 'https://meet.example.com/x' };

describe('add to calendar links', () => {
  it('builds a Google URL with UTC stamps', () => {
    const u = new URL(googleCalendarUrl(e));
    expect(u.searchParams.get('dates')).toBe('20261201T150000Z/20261201T153000Z');
    expect(u.searchParams.get('text')).toBe('Intro, 30 min');
    expect(u.searchParams.get('location')).toBe(e.location);
    expect(u.searchParams.has('details')).toBe(false);
  });
  it('builds an Outlook URL', () => {
    const u = new URL(outlookCalendarUrl(e));
    expect(u.searchParams.get('startdt')).toBe(e.start);
    expect(u.searchParams.get('subject')).toBe(e.title);
  });
  it('builds an ics with escaped text', () => {
    const body = decodeURIComponent(icsDataUrl(e).split(',').slice(1).join(','));
    expect(body).toContain('DTSTART:20261201T150000Z');
    expect(body).toContain('SUMMARY:Intro\\, 30 min');
    expect(body.startsWith('BEGIN:VCALENDAR')).toBe(true);
  });
});
