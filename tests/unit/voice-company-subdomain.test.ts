import { describe, expect, it } from 'vitest';

import { companyFromDomain } from '@/lib/voice-people';

describe('company name from an attendee domain', () => {
  it('ignores the subdomain when the company name is short', () => {
    expect(companyFromDomain('eng.ibm.com')).toBe('Ibm');
    expect(companyFromDomain('mail.hp.com')).toBe('Hp');
    expect(companyFromDomain('team.x.ai')).toBe('X');
    expect(companyFromDomain('sub.sap.de')).toBe('Sap');
  });

  it('still skips two-part suffixes', () => {
    expect(companyFromDomain('acme-corp.co.uk')).toBe('Acme-corp');
    expect(companyFromDomain('mail.acme.com.ar')).toBe('Acme');
    expect(companyFromDomain('acme.com.br')).toBe('Acme');
    expect(companyFromDomain('dev.acme.co.jp')).toBe('Acme');
    expect(companyFromDomain('acme.gob.ar')).toBe('Acme');
  });

  it('keeps plain domains as they were', () => {
    expect(companyFromDomain('globex.com')).toBe('Globex');
    expect(companyFromDomain('mail.acme.com')).toBe('Acme');
    expect(companyFromDomain('fake-guest.test')).toBe('Fake-guest');
  });
});
