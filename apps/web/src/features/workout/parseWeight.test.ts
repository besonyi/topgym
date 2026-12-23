import { parseWeight } from './parseWeight';

describe('parseWeight', () => {
  it.each([
    ['62,5', 62_500],
    ['62.5', 62_500],
    [' 60 ', 60_000],
    ['0', 0],
    ['1000', 1_000_000],
  ])('reads %j as %d g', (text, grams) => expect(parseWeight(text)).toBe(grams));

  it.each(['', 'abc', '-5', '1001', '6,2,5'])('takes no weight from %j', (text) => expect(parseWeight(text)).toBeNull());
});
