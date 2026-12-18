import { z } from 'zod';

/**
 * Writable properties of a date element. Docs derives the display text.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#DateElementProperties
 */
export const DateElementProperties = z.strictObject({
  timestamp: z.iso
    .datetime()
    .regex(/^(?!0000).*T\d\d:\d\d:\d\d(?:\.\d{1,9})?Z$/)
    .describe(
      'UTC timestamp with seconds and up to nine fractional digits, for example 2028-02-29T05:00:00Z.',
    ),
  timeZoneId: z
    .string()
    .refine((timeZone) => {
      try {
        new Intl.DateTimeFormat('en', { timeZone });
        return !/^[+-]/.test(timeZone);
      } catch {
        return false;
      }
    }, 'Expected a named time zone.')
    .optional()
    .describe('Display time zone, for example America/New_York. Defaults to UTC.'),
  locale: z
    .enum([
      'af',
      'am',
      'ar',
      'as',
      'az',
      'be',
      'bg',
      'bn',
      'ca',
      'cs',
      'da',
      'de',
      'el',
      'en',
      'en-CA',
      'en-GB',
      'es',
      'es-419',
      'et',
      'eu',
      'fa',
      'fi',
      'fil',
      'fr',
      'fr-CA',
      'gl',
      'gu',
      'hi',
      'hr',
      'hu',
      'hy',
      'id',
      'is',
      'it',
      'iw',
      'ja',
      'ka',
      'kk',
      'km',
      'kn',
      'ko',
      'lo',
      'lt',
      'lv',
      'mk',
      'ml',
      'mn',
      'mr',
      'ms',
      'ne',
      'nl',
      'no',
      'or',
      'pa',
      'pl',
      'pt-BR',
      'pt-PT',
      'ro',
      'ru',
      'si',
      'sk',
      'sl',
      'sq',
      'sr',
      'sv',
      'sw',
      'ta',
      'te',
      'th',
      'tr',
      'uk',
      'ur',
      'uz',
      'vi',
      'zh-CN',
      'zh-HK',
      'zh-TW',
      'zu',
      'cy',
      'my',
    ])
    .optional()
    .describe('Display locale. Defaults to en.'),
  dateFormat: z
    .enum([
      'DATE_FORMAT_MONTH_DAY_ABBREVIATED',
      'DATE_FORMAT_MONTH_DAY_FULL',
      'DATE_FORMAT_MONTH_DAY_YEAR_ABBREVIATED',
      'DATE_FORMAT_ISO8601',
    ])
    .optional()
    .describe('Date display format. Defaults to abbreviated month, day, and year.'),
  timeFormat: z
    .enum(['TIME_FORMAT_DISABLED', 'TIME_FORMAT_HOUR_MINUTE', 'TIME_FORMAT_HOUR_MINUTE_TIMEZONE'])
    .optional()
    .describe('Time display format. Defaults to hiding the time.'),
});
