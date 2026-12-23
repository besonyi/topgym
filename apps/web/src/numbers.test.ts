import { gramsText, parseGrams, parseNumber, stepped } from './numbers';

describe('typed numbers', () => {
  it.each([
    ['62,5', 62.5],
    ['62.5', 62.5],
    [' 8 ', 8],
    ['0', 0],
    [',5', 0.5],
    ['5,', 5],
  ])('reads "%s"', (text, value) => expect(parseNumber(text)).toBe(value));

  it.each(['', ' ', 'abc', '1.234,5', '-5', '1e3', ',', '5 5'])('does not read "%s"', (text) => {
    expect(parseNumber(text)).toBeNull();
  });

  it('keeps weights in whole grams', () => {
    expect(parseGrams('62,5')).toBe(62_500);
    expect(parseGrams('0.1')).toBe(100);
    expect(parseGrams('1,255')).toBe(1255);
    expect(parseGrams('')).toBeNull();
  });

  it('writes grams as they are typed', () => {
    expect(gramsText(62_500)).toBe('62.5');
    expect(gramsText(1_000_000)).toBe('1000');
    expect(gramsText(null)).toBe('');
  });
});

describe('the buttons of a number', () => {
  const limits = { step: 2.5, min: 0, max: 1000 };
  it('go up and down by a step', () => {
    expect(stepped('62,5', 1, limits)).toBe('65');
    expect(stepped('62.5', -1, limits)).toBe('60');
    expect(stepped('0.3', -1, { ...limits, step: 0.1 })).toBe('0.2');
  });
  it('stop at the limits', () => {
    expect(stepped('1', -1, limits)).toBe('0');
    expect(stepped('999', 1, limits)).toBe('1000');
    expect(stepped('1', -1, { step: 1, min: 1, max: 20 })).toBe('1');
  });
  it('do not bring a number back that is past a limit already, unless they lead there', () => {
    expect(stepped('101', 1, { step: 1, min: 1, max: 100 })).toBe('101');
    expect(stepped('101', -1, { step: 1, min: 1, max: 100 })).toBe('100');
  });
  it('start from the lowest when there is no number', () => {
    expect(stepped('', 1, limits)).toBe('2.5');
    expect(stepped('', -1, limits)).toBe('');
    expect(stepped('x', 1, { step: 1, min: 1, max: 20 })).toBe('1');
  });
});
