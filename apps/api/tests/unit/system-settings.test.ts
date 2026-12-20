import { describe, expect, it } from 'vitest';
import { coerceSystemSetting, SYSTEM_SETTINGS, systemSettingDef, validateSystemSetting } from '@edu-crm/shared';
import { decryptSetting, encryptSetting, generateSecret } from '../../src/lib/system-settings';

const def = (key: string) => systemSettingDef(key)!;

describe('system settings registry', () => {
  it('has unique keys', () => {
    const keys = SYSTEM_SETTINGS.map((s) => s.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('validates numbers, times, chats and secrets like the services do', () => {
    expect(validateSystemSetting(def('LEAD_SLA_MINUTES'), '15')).toEqual({ ok: true, value: '15' });
    expect(validateSystemSetting(def('LEAD_SLA_MINUTES'), '0').ok).toBe(false);
    expect(validateSystemSetting(def('LEAD_SLA_MINUTES'), '1.5').ok).toBe(false);
    expect(validateSystemSetting(def('REMINDER_MORNING_TIME'), '8:00').ok).toBe(false);
    expect(validateSystemSetting(def('REMINDER_MORNING_TIME'), '08:00').ok).toBe(true);
    expect(validateSystemSetting(def('LEAD_SLA_WORK_HOURS'), '09:00-21:00').ok).toBe(true);
    expect(validateSystemSetting(def('TELEGRAM_LEADS_CHAT_ID'), '-1001234567890').ok).toBe(true);
    expect(validateSystemSetting(def('TELEGRAM_LEADS_CHAT_ID'), '@channel').ok).toBe(false);
    expect(validateSystemSetting(def('TELEGRAM_CHANNEL_ID'), '@my_channel').ok).toBe(true);
    expect(validateSystemSetting(def('LEAD_WEBHOOK_SECRET'), 'short').ok).toBe(false);
    expect(validateSystemSetting(def('LEAD_WEBHOOK_SECRET'), generateSecret()).ok).toBe(true);
    expect(validateSystemSetting(def('META_APP_ID'), 'abc').ok).toBe(false);
    expect(validateSystemSetting(def('PAID_CHANNEL_SITE_URL'), 'javascript:alert(1)').ok).toBe(false);
    expect(validateSystemSetting(def('PAID_CHANNEL_SITE_URL'), 'https://inventor.uz/obuna').ok).toBe(true);
    expect(validateSystemSetting(def('EMAIL_VERIFICATION'), 'maybe').ok).toBe(false);
  });

  it('rejects empty and multi-line values', () => {
    expect(validateSystemSetting(def('MAIL_FROM'), '   ').ok).toBe(false);
    expect(validateSystemSetting(def('MAIL_FROM'), 'a\nb').ok).toBe(false);
  });

  it('coerces to the type the services keep in env', () => {
    expect(coerceSystemSetting(def('QUIZ_DEADLINE_HOURS'), '48')).toBe(48);
    expect(coerceSystemSetting(def('REMINDERS_ENABLED'), 'false')).toBe(false);
    expect(coerceSystemSetting(def('DEBTORS_REPORT_WEEKDAY'), '3')).toBe(3);
    expect(coerceSystemSetting(def('SMTP_SECURE'), 'true')).toBe('true');
  });
});

describe('secret storage', () => {
  it('round-trips and never stores plain text', () => {
    const stored = encryptSetting('super-secret-token-value');
    expect(stored).not.toContain('super-secret');
    expect(decryptSetting(stored)).toBe('super-secret-token-value');
  });

  it('refuses tampered or foreign values', () => {
    const stored = encryptSetting('abc');
    expect(decryptSetting(stored.slice(0, -4) + 'AAAA')).toBeNull();
    expect(decryptSetting('plain')).toBeNull();
    expect(decryptSetting(null)).toBeNull();
  });
});
