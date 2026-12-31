import { describe, expect, it } from 'vitest';
import { formatSerial, nextSerial, parseSerial, sequenceKey } from '@/lib/numbering-format';
import { resolveSerialSetting } from '@/lib/numbering';
import { formatIban, ibanWithCheckDigits, isValidIban, normalizeIban, validateIban } from '@/lib/iban';
import { makeCompany } from './helpers/fixtures';

describe('شمارهٔ سریال: پیشوند + شماره و تمام‌عددی', () => {
  it('شمارهٔ بعدی هر دو الگو', () => {
    expect(nextSerial('00g165')).toBe('00g166');
    expect(nextSerial('5566')).toBe('5567');
    expect(nextSerial('0071')).toBe('0072');
    expect(nextSerial('RQ-9')).toBe('RQ-10');
    expect(nextSerial('۴۵۶۶')).toBe('4567');
    expect(nextSerial('')).toBeNull();
    expect(nextSerial('بدون شماره')).toBeNull();
  });

  it('تجزیهٔ پیشوند (صفرهای 00g جزو پیشوندند)', () => {
    expect(parseSerial('00g165')).toEqual({ prefix: '00g', value: 165, pad: 0 });
    expect(parseSerial('0071')).toEqual({ prefix: '', value: 71, pad: 4 });
  });

  it('قالب‌بندی با صفر پیشرو و کلید شمارنده', () => {
    expect(formatSerial('00g', 166)).toBe('00g166');
    expect(formatSerial('', 72, 4)).toBe('0072');
    expect(sequenceKey('00g', 'INVOICE')).toBe('serial-00g');
    expect(sequenceKey('', 'SERVICES')).toBe('serial-num-SERVICES');
  });

  it('تنظیم هر نوع سند: رسمی‌ها از پیشوند شرکت، بقیه از serialConfig یا پیش‌فرض قالب', () => {
    const company = makeCompany({
      numberPrefix: '00g',
      numberStart: 166,
      serialConfig: { SERVICES: { prefix: '', start: 4567, pad: 0 }, PROFORMA: { prefix: 'X', start: 1, pad: 0 } },
    });
    expect(resolveSerialSetting(company, 'PROFORMA')).toEqual({ prefix: '00g', start: 166, pad: 0 });
    expect(resolveSerialSetting(company, 'INVOICE').prefix).toBe('00g');
    expect(resolveSerialSetting(company, 'MULTI_STAGE')).toEqual({ prefix: '00g', start: 166, pad: 0 });
    expect(resolveSerialSetting(company, 'SERVICES')).toEqual({ prefix: '', start: 4567, pad: 0 });
    expect(resolveSerialSetting(company, 'PROFORMA_SIMPLE')).toEqual({ prefix: '', start: 1, pad: 0 });
  });
});

describe('شمارهٔ شبا (IR + ۲۴ رقم، mod-97)', () => {
  // شمارهٔ ساختگی: رقم کنترل برای یک BBAN ساختگی ساخته می‌شود (هیچ حساب واقعی در آزمون نیست)
  const fake = ibanWithCheckDigits('0123456789012345678901');

  it('شبای ساختگی با رقم کنترل درست معتبر است', () => {
    expect(fake).toMatch(/^IR\d{24}$/);
    expect(isValidIban(fake)).toBe(true);
  });

  it('فاصله، خط تیره، حروف کوچک و ارقام فارسی پذیرفته می‌شود', () => {
    const spaced = formatIban(fake).toLowerCase();
    expect(isValidIban(spaced)).toBe(true);
    const persian = fake.replace(/\d/g, (d) => String.fromCharCode(0x06f0 + Number(d)));
    expect(normalizeIban(persian)).toBe(fake);
    expect(isValidIban(`${fake.slice(0, 4)}-${fake.slice(4)}`)).toBe(true);
  });

  it('رقم کنترل اشتباه، طول اشتباه یا کشور دیگر رد می‌شود', () => {
    const lastDigit = Number(fake.at(-1));
    const wrong = `${fake.slice(0, -1)}${(lastDigit + 1) % 10}`;
    expect(validateIban(wrong)).toEqual({ ok: false, error: 'checksum' });
    expect(validateIban(fake.slice(0, -1))).toEqual({ ok: false, error: 'format' });
    expect(validateIban(`DE${fake.slice(2)}`)).toEqual({ ok: false, error: 'format' });
    expect(validateIban('')).toEqual({ ok: false, error: 'empty' });
  });
});
