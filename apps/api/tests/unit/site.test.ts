import { describe, expect, it } from 'vitest';
import { categoryFromSlug, latinToCyrillic, pickText, slugify } from '@edu-crm/shared';
import { normalizeLeadPhone } from '../../src/lib/inbound-lead';

describe('site helpers', () => {
  it('transliterates Uzbek Latin to Cyrillic', () => {
    expect(latinToCyrillic("O'zbekiston")).toBe('Ўзбекистон');
    expect(latinToCyrillic("Qo'qon shahar")).toBe('Қўқон шаҳар');
    expect(latinToCyrillic('Shaxsiy kabinet')).toBe('Шахсий кабинет');
    expect(latinToCyrillic("choy, g'oya, yoshlar, yangi")).toBe('чой, ғоя, ёшлар, янги');
    expect(latinToCyrillic('eshik va poema')).toBe('эшик ва поэма');
    expect(latinToCyrillic("ma'lumot")).toBe('маълумот');
    expect(latinToCyrillic('SMM kursi')).toBe('СММ курси');
  });

  it('leaves tags, links and handles alone', () => {
    expect(latinToCyrillic('<b>Salom</b> https://inventor.uz @inventor_center')).toBe('<b>Салом</b> https://inventor.uz @inventor_center');
  });

  it('makes URL slugs', () => {
    expect(slugify("Full Stack Buxgalteriya")).toBe('full-stack-buxgalteriya');
    expect(slugify("Grafik dizayn (o'quv)")).toBe('grafik-dizayn-oquv');
    expect(slugify('  Front-End  ')).toBe('front-end');
  });

  it('picks the translation, falls back to Latin (transliterated for uz-cyrl)', () => {
    const row = { name: 'Grafik dizayn', translations: { ru: { name: 'Графический дизайн' } } };
    expect(pickText(row, 'name', 'uz')).toBe('Grafik dizayn');
    expect(pickText(row, 'name', 'ru')).toBe('Графический дизайн');
    expect(pickText(row, 'name', 'uz-cyrl')).toBe('График дизайн');
    expect(pickText({ name: 'X', translations: null }, 'name', 'ru')).toBe('X');
  });

  it('parses category slugs', () => {
    expect(categoryFromSlug('business-hr')).toBe('BUSINESS_HR');
    expect(categoryFromSlug('nope')).toBeNull();
  });

  it('normalizes lead phones', () => {
    expect(normalizeLeadPhone('90 123 45 67')).toBe('+998901234567');
    expect(normalizeLeadPhone('+998 (97) 595-95-03')).toBe('+998975959503');
    expect(normalizeLeadPhone('+7 916 123 45 67')).toBe('+79161234567');
    expect(normalizeLeadPhone('123')).toBeNull();
  });
});
