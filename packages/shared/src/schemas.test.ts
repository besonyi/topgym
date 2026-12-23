import { changePasswordSchema, signInSchema } from './schemas';

/** Long runs of mixed combining marks are what NFKC is slow on; this is just over the raw cap. */
const oversized = '\u0301'.repeat(600) + '\u0316'.repeat(600);

describe('password text', () => {
  afterEach(() => vi.restoreAllMocks());

  /** The lengths of every string the parse asked to have normalised. */
  function normalisedLengths(parse: () => { success: boolean }, succeeds: boolean): number[] {
    const spy = vi.spyOn(String.prototype, 'normalize');
    expect(parse().success).toBe(succeeds);
    return spy.mock.contexts.map((text) => String(text).length);
  }

  it('is normalised when it is within the raw cap', () => {
    const lengths = normalisedLengths(
      () => signInSchema.safeParse({ username: 'ana', password: 'correct horse' }),
      true,
    );
    expect(lengths).toContain('correct horse'.length);
  });

  it.each([
    ['a sign-in password', () => signInSchema.safeParse({ username: 'ana', password: oversized })],
    ['a current password', () => changePasswordSchema.safeParse({ current: oversized, next: 'a long password' })],
    ['a new password', () => changePasswordSchema.safeParse({ current: 'a long password', next: oversized })],
    ['both passwords', () => changePasswordSchema.safeParse({ current: oversized, next: oversized })],
  ])('over the raw cap is refused without being normalised: %s', (_name, parse) => {
    expect(normalisedLengths(parse, false).filter((length) => length > 1000)).toEqual([]);
  });
});
