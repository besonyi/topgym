import { ERROR_CODES } from '@topgym/shared';
import { readdirSync, readFileSync } from 'node:fs';
import { ApiError, NetworkError } from '../api';
import en from './en.json';
import { errorText } from './errorText';
import i18n from './index';

const SRC = `${import.meta.dirname}/..`;

/** Every key of en.json as i18next takes it: `tabs.home`; a plural only without its ending. */
function keysOf(texts: object, before = ''): string[] {
  return Object.entries(texts).flatMap(([name, value]) =>
    typeof value === 'object'
      ? keysOf(value, `${before}${name}.`)
      : [`${before}${name}`.replace(/_(zero|one|few|other)$/, '')],
  );
}
const known = new Set(keysOf(en));

/** The app's own files, without tests. */
const sources = readdirSync(SRC, { recursive: true, encoding: 'utf8' })
  .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file) && !file.startsWith('test/'))
  .map((file) => ({ file, code: readFileSync(`${SRC}/${file}`, 'utf8') }));

describe('texts', () => {
  it('has every key that the code asks for', () => {
    const asked = sources.flatMap(({ file, code }) =>
      [...code.matchAll(/(?:\bt\(|i18nKey=)\s*['"`]([^'"`$]+)['"`]/g)].map(([, key]) => ({ file, key })),
    );
    expect(asked.length).toBeGreaterThan(20);
    expect(asked.filter(({ key }) => !known.has(key))).toEqual([]);
  });

  it('has no key that the code never mentions', () => {
    const code = sources.map((source) => source.code).join('\n');
    const unused = [...known].filter((key) => !key.startsWith('errors.') && !code.includes(key));
    expect(unused).toEqual([]);
  });

  it('has no empty text', () => {
    const empty = (texts: object): boolean =>
      Object.values(texts).some((value) => (typeof value === 'object' ? empty(value) : !String(value).trim()));
    expect(empty(en)).toBe(false);
  });

  it('fails a test that shows a missing text', () => {
    expect(() => i18n.t('no.such.key' as 'app.name')).toThrow('Missing text: no.such.key');
  });
});

describe('errorText', () => {
  const t = i18n.t;

  it.each(ERROR_CODES)('has a clear text for %s', (code) => {
    const text = errorText(t, new ApiError(400, code));
    expect(text).toMatch(/^[A-Z].+\.$/);
    expect(text).not.toContain('_');
  });

  it('says how long to wait, in whole minutes', () => {
    expect(errorText(t, new ApiError(429, 'rate_limited', 541))).toContain('10 minutes');
    expect(errorText(t, new ApiError(429, 'rate_limited', 60))).toContain('1 minute.');
    expect(errorText(t, new ApiError(429, 'rate_limited', 5))).toContain('1 minute.');
  });

  it('says that there is no connection', () => {
    expect(errorText(t, new NetworkError())).toContain('No connection');
  });

  it('has a general text for a code it does not know, and for anything else', () => {
    const general = errorText(t, new ApiError(500, 'internal'));
    expect(errorText(t, new ApiError(418, 'teapot' as 'internal'))).toBe(general);
    expect(errorText(t, new Error('oops'))).toBe(general);
  });

  it('lets a screen say it in its own words', () => {
    expect(errorText(t, new ApiError(403, 'wrong_credentials'), { wrong_credentials: 'app.name' })).toBe('TopGYM');
  });
});
