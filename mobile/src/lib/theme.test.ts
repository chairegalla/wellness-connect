import { colors, TOUCH_SIZE } from './theme';

type Name = keyof typeof colors;

function luminance(color: string): number {
  const [red, green, blue] = [1, 3, 5]
    .map((at) => parseInt(color.slice(at, at + 2), 16) / 255)
    .map((part) => (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4));
  return 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
}

/** As WCAG 2.1 defines it: from 1 for the same colour to 21 for black on white. */
function contrast(one: Name, other: Name): number {
  const [low, high] = [luminance(colors[one]), luminance(colors[other])].sort((a, b) => a - b);
  return (high! + 0.05) / (low! + 0.05);
}

describe('the colours', () => {
  it.each<[Name, Name]>([
    ['text', 'background'],
    ['muted', 'background'],
    ['accent', 'background'],
    ['danger', 'background'],
    ['ok', 'background'],
    ['background', 'accent'],
    ['text', 'accentBackground'],
    ['accent', 'accentBackground'],
    ['danger', 'dangerBackground'],
  ])('make %s readable on %s', (text, background) => {
    expect(contrast(text, background)).toBeGreaterThanOrEqual(4.5);
  });

  it('make the edges of fields and buttons visible', () => {
    expect(contrast('line', 'background')).toBeGreaterThanOrEqual(3);
    expect(contrast('accent', 'background')).toBeGreaterThanOrEqual(3);
  });
});

it('makes everything that can be touched large enough', () => {
  expect(TOUCH_SIZE).toBeGreaterThanOrEqual(44);
});
