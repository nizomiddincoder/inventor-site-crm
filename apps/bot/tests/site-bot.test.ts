import { describe, expect, it } from 'vitest';
import { coursePayload, linkPayload } from '../src/onboarding';
import { allLangs, asLang, tr } from '../src/i18n';
import { buttonsForRole } from '../src/menu';

describe('website deep links', () => {
  it('course_<slug> opens a course', () => {
    expect(coursePayload('course_front-end')).toBe('front-end');
    expect(coursePayload('course_FULL-stack')).toBe('full-stack');
    expect(coursePayload('reklama1')).toBeNull();
    expect(coursePayload('course_')).toBeNull();
    expect(coursePayload(undefined)).toBeNull();
  });

  it('link_<token> is a student link only with a long random token', () => {
    expect(linkPayload('link_abcdefghijklmnopqrstuvwxyz012345')).toBe('abcdefghijklmnopqrstuvwxyz012345');
    expect(linkPayload('link_short')).toBeNull();
    expect(linkPayload('link_bad token with spaces 1234567')).toBeNull();
  });
});

describe('bot languages', () => {
  it('three languages, Cyrillic generated, placeholders and tags kept', () => {
    expect(tr('uz-latn', 'apply.done', { course: 'Frontend' })).toContain('<b>Frontend</b> kursiga');
    expect(tr('ru', 'apply.done', { course: 'Frontend' })).toContain('<b>Frontend</b>');
    const cyr = tr('uz-cyrl', 'apply.done', { course: 'Frontend' });
    expect(cyr).toContain('<b>Frontend</b>');
    expect(cyr).toMatch(/[а-яўқғҳ]/i);
    expect(asLang('xx')).toBe('uz-latn');
  });

  it('lead menu follows the language; handlers know every variant', () => {
    expect(buttonsForRole('LEAD', 'ru').flat()).toContain('📚 Курсы');
    expect(buttonsForRole('LEAD').flat()).toContain('📚 Kurslar');
    expect(allLangs('btn.courses')).toEqual(expect.arrayContaining(['📚 Kurslar', '📚 Курсы']));
    expect(allLangs('btn.courses')).toHaveLength(3);
  });
});
