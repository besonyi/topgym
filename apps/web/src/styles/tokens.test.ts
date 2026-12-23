import { readFileSync } from 'node:fs';

const css = readFileSync(`${import.meta.dirname}/tokens.css`, 'utf8');

function colour(token: string): string {
  const value = new RegExp(`--${token}:\\s*(#[0-9a-f]{6});`, 'i').exec(css)?.[1];
  if (!value) throw new Error(`tokens.css has no colour --${token}`);
  return value;
}

/** Relative luminance as WCAG 2 defines it. */
function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5]
    .map((at) => parseInt(hex.slice(at, at + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a: string, b: string): number {
  const [light, dark] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (light + 0.05) / (dark + 0.05);
}

const SURFACES = ['bg', 'floor', 'raised', 'raised-pressed'];
const TEXT_PAIRS = [
  ...SURFACES.flatMap((surface) => [
    ['text', surface],
    ['text-quiet', surface],
  ]),
  ['accent', 'bg'],
  ['accent', 'floor'],
  ['on-accent', 'accent'],
  ['on-accent', 'accent-pressed'],
];
/** Edges and marks that someone has to see to use a control. */
const CONTROL_PAIRS = [
  ['edge', 'bg'],
  ['edge', 'floor'],
  ['accent', 'raised'],
];

describe('design tokens', () => {
  it('uses the colours of the exercise loops', () => {
    expect([colour('bg'), colour('floor'), colour('accent')]).toEqual(['#08090a', '#1a1c1f', '#ff5a1f']);
  });

  it.each(TEXT_PAIRS)('%s on %s has AA contrast for text', (text, background) => {
    expect(contrast(colour(text), colour(background))).toBeGreaterThanOrEqual(4.5);
  });

  it.each(CONTROL_PAIRS)('%s on %s has AA contrast for controls', (mark, background) => {
    expect(contrast(colour(mark), colour(background))).toBeGreaterThanOrEqual(3);
  });

  it('measures contrast as WCAG does', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrast('#767676', '#ffffff')).toBeCloseTo(4.54, 2);
  });
});
