import { describe, expect, it } from 'vitest';
import { parseBounce } from '@/lib/crm-email-bounce';

describe('parseBounce', () => {
  it('reads the failed recipient from a Delivery Status Notification', () => {
    const text = 'Reporting-MTA: dns; x\nFinal-Recipient: rfc822; Ana@Acme.com\nStatus: 5.1.1\n';
    expect(parseBounce({ from: 'Mail Delivery Subsystem <mailer-daemon@googlemail.com>', subject: 'Delivery Status Notification (Failure)', text })).toBe('ana@acme.com');
  });

  it('falls back to the first address in the body', () => {
    const text = "Your message wasn't delivered to bob@corp.io because the address couldn't be found.";
    expect(parseBounce({ from: 'postmaster@corp.io', subject: 'Undeliverable: Hola', text })).toBe('bob@corp.io');
  });

  it('ignores delay notices and temporary statuses', () => {
    expect(parseBounce({ from: 'mailer-daemon@x.com', subject: 'Delivery Status Notification (Delay)', text: 'to a@b.com' })).toBeNull();
    expect(parseBounce({ from: 'mailer-daemon@x.com', subject: 'Returned mail', text: 'Final-Recipient: rfc822; a@b.com\nStatus: 4.2.2' })).toBeNull();
  });

  it('ignores normal emails, even with a bounce-like subject', () => {
    expect(parseBounce({ from: 'ana@acme.com', subject: 'Undeliverable?', text: 'hola' })).toBeNull();
  });
});
