import { describe, expect, it } from 'vitest';
import { normalizeUzPhone, LeadSource } from '@edu-crm/shared';
import { mapLeadSource, webhookLeadSchema } from '../../src/modules/leads/lead-webhook';

describe('normalizeUzPhone', () => {
  it.each([
    ['+998 90 123-45-67', '+998901234567'],
    ['998901234567', '+998901234567'],
    ['901234567', '+998901234567'],
    ['(90) 123 45 67', '+998901234567'],
    ['8 90 1234567', '+998901234567'],
    [' +998(33)7778899 ', '+998337778899'],
  ])('%s → %s', (raw, expected) => {
    expect(normalizeUzPhone(raw)).toBe(expected);
  });

  it.each(['', '12345', '+7 912 345 67 89', '+998 01 234 56 78', '99890123456789', null, undefined])(
    'rejects %s',
    (raw) => {
      expect(normalizeUzPhone(raw as string)).toBeNull();
    }
  );
});

describe('mapLeadSource', () => {
  it('defaults to INSTAGRAM and is case-insensitive', () => {
    expect(mapLeadSource(undefined)).toBe(LeadSource.INSTAGRAM);
    expect(mapLeadSource('instagram')).toBe(LeadSource.INSTAGRAM);
    expect(mapLeadSource('Instagram')).toBe(LeadSource.INSTAGRAM);
    expect(mapLeadSource('ig')).toBe(LeadSource.INSTAGRAM);
    expect(mapLeadSource('telegram')).toBe(LeadSource.TELEGRAM);
    expect(mapLeadSource('walk-in')).toBe(LeadSource.WALK_IN);
    expect(mapLeadSource('tiktok')).toBe(LeadSource.OTHER);
  });
});

describe('webhookLeadSchema', () => {
  it('treats empty ManyChat variables as missing', () => {
    const parsed = webhookLeadSchema.parse({ first_name: 'Ali', last_name: '', phone: '901234567', campaign: '' });
    expect(parsed.last_name).toBeUndefined();
    expect(parsed.campaign).toBeUndefined();
  });

  it('requires phone', () => {
    expect(() => webhookLeadSchema.parse({ first_name: 'Ali' })).toThrow();
  });
});
