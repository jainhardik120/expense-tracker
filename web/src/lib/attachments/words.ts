const UNITS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
  'seventeen',
  'eighteen',
  'nineteen',
];

const TENS = ['twenty', 'thirty', 'forty', 'fifty', 'sixty', 'seventy', 'eighty', 'ninety'];

const FIRST_TEN = 20;
const TEN = 10;
const HUNDRED = 100;
const PAISE_PER_RUPEE = 100;
const THOUSAND = 1000;
const LAKH = 100_000;
const CRORE = 10_000_000;

const SCALES = new Map([
  ['thousand', THOUSAND],
  ['lakh', LAKH],
  ['lakhs', LAKH],
  ['lac', LAKH],
  ['crore', CRORE],
  ['crores', CRORE],
]);

const VALUES = new Map<string, number>([
  ...UNITS.map((word, index): [string, number] => [word, index]),
  ...TENS.map((word, index): [string, number] => [word, FIRST_TEN + index * TEN]),
]);

const PAISE = new Set(['paisa', 'paise']);
const CURRENCY = new Set(['rupees', 'rupee', 'rs', 'inr']);

const wordsOf = (text: string) =>
  text
    .toLowerCase()
    .split(/[^a-z]+/u)
    .filter((word) => word !== '');

const numberFrom = (words: string[]) => {
  let total = 0;
  let current = 0;
  let seen = false;
  for (const word of words) {
    const value = VALUES.get(word);
    const scale = SCALES.get(word);
    if (value !== undefined) {
      current += value;
      seen = true;
    } else if (word === 'hundred') {
      current = (current === 0 ? 1 : current) * HUNDRED;
      seen = true;
    } else if (scale !== undefined) {
      total += (current === 0 ? 1 : current) * scale;
      current = 0;
      seen = true;
    } else if (word !== 'and') {
      return null;
    }
  }
  return seen ? total + current : null;
};

const isNumberWord = (word: string) =>
  VALUES.has(word) || SCALES.has(word) || word === 'hundred' || word === 'and';

const spokenBefore = (words: string[], end: number) => {
  let start = end;
  while (start > 0 && isNumberWord(words.at(start - 1) ?? '')) {
    start -= 1;
  }
  return words.slice(start, end);
};

const withoutLeadingAnd = (words: string[]) => (words.at(0) === 'and' ? words.slice(1) : words);

const paiseAfter = (words: string[], from: number) => {
  const paiseAt = words.findIndex((word, index) => index >= from && PAISE.has(word));
  if (paiseAt === -1) {
    return 0;
  }
  return numberFrom(withoutLeadingAnd(words.slice(from, paiseAt)));
};

export const amountInWords = (text: string): number | null => {
  const all = wordsOf(text);
  const only = all.indexOf('only');
  const words = only === -1 ? all : all.slice(0, only);
  const currencyAt = words.findIndex((word) => CURRENCY.has(word));
  if (currencyAt === -1) {
    return null;
  }
  const before = spokenBefore(words, currencyAt);
  if (before.some((word) => word !== 'and')) {
    const rupees = numberFrom(before);
    const paise = paiseAfter(words, currencyAt + 1);
    return rupees === null || paise === null ? null : rupees + paise / PAISE_PER_RUPEE;
  }
  const spoken = words.slice(currencyAt + 1);
  const paiseAt = spoken.findIndex((word) => PAISE.has(word));
  if (paiseAt === -1) {
    return numberFrom(spoken);
  }
  const split = spoken.slice(0, paiseAt).lastIndexOf('and');
  const rupees = numberFrom(split === -1 ? [] : spoken.slice(0, split));
  const paise = numberFrom(spoken.slice(split + 1, paiseAt));
  if (paise === null) {
    return null;
  }
  return (rupees ?? 0) + paise / PAISE_PER_RUPEE;
};
