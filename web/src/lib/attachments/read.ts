import type { AttachmentReading } from '@/db/attributes';

import { amountInWords } from './words';

type OcrBox = { left: number; top: number; right: number; bottom: number };

export type OcrLine = { text: string; box?: OcrBox | null };

export type ReadInput = {
  lines: OcrLine[];
  fileName?: string | null;
  capturedAt?: string | null;
  today: string;
};

type Token = { value: string; lower: string; kind: 'word' | 'digits' | 'mark' };

type Row = { text: string; lower: string; tokens: Token[] };

type BoxedLine = { text: string; box: OcrBox };

type Found = { value: number; start: number; end: number; negative: boolean };

const ROW_OVERLAP = 0.5;
const TWO_DIGIT_YEAR_BASE = 2000;
const TWO_DIGIT_YEAR = 100;
const HOURS_PER_HALF_DAY = 12;
const MAX_DAY = 31;
const MONTHS_IN_YEAR = 12;
const ISO_DATE_LENGTH = 10;
const REFERENCE_DIGITS = 12;
const DATE_PART_WIDTH = 2;
const SHORT_MONTH = 3;
const YEAR_DIGITS = 4;
const SHORT_YEAR_DIGITS = 2;
const MAX_DAY_DIGITS = 2;
const MAX_DECIMALS = 2;
const CARD_DIGITS = 4;
const MIN_MASK = 2;
const STAMP_DATE_DIGITS = 8;
const STAMP_TIME_DIGITS = 6;
const STAMP_PARTS = 3;
const SECOND_SEPARATOR = 3;
const THIRD_PART = 4;
const PAISE_PER_RUPEE = 100;

const TOTAL_LABELS = [
  'bill total',
  'grand total',
  'total amount',
  'amount paid',
  'total paid',
  'you paid',
  'paid amount',
  'order total',
  'net payable',
  'amount payable',
  'to pay',
  'total',
];

const NOT_TOTAL = ['item total', 'sub total', 'subtotal', 'mrp', 'total savings', 'total discount'];

const DATE_CONTEXT = ['placed', 'ordered', 'paid', 'payment', 'date', 'delivered', 'arrived'];

const KNOWN_MERCHANTS = [
  'Swiggy',
  'Zomato',
  'Blinkit',
  'Zepto',
  'Instamart',
  'BigBasket',
  'Amazon',
  'Flipkart',
  'Myntra',
  'Uber',
  'Ola',
  'Rapido',
  'Dunzo',
  'BookMyShow',
  'MakeMyTrip',
  'IRCTC',
];

const MERCHANT_NAMES: Array<[string, string]> = [
  ['blink commerce', 'Blinkit'],
  ['grofers', 'Blinkit'],
  ['bundl technologies', 'Swiggy'],
  ['zomato', 'Zomato'],
  ['eternal limited', 'Zomato'],
  ['geddit convenience', 'Zepto'],
  ['kiranakart', 'Zepto'],
];

const MONTH_NAMES = [
  'january',
  'february',
  'march',
  'april',
  'may',
  'june',
  'july',
  'august',
  'september',
  'october',
  'november',
  'december',
];

const MONTHS = new Map<string, number>([
  ...MONTH_NAMES.map((name, index): [string, number] => [name, index + 1]),
  ...MONTH_NAMES.map((name, index): [string, number] => [name.slice(0, SHORT_MONTH), index + 1]),
  ['sept', MONTH_NAMES.indexOf('september') + 1],
]);

const ORDINALS = new Set(['st', 'nd', 'rd', 'th']);
const DATE_SEPARATORS = new Set(['/', '.', '-']);
const YEAR_SEPARATORS = new Set([',', "'", '’', '-']);
const MASK_MARKS = new Set(['*', '•', 'x']);
const REFERENCE_WORDS = new Set(['utr', 'upi', 'ref', 'reference', 'txn']);
const TOKEN = /\p{L}+|\d+|[^\s\p{L}\d]/gu;

const tokenize = (text: string): Token[] =>
  [...text.matchAll(TOKEN)].map(([value]) => {
    const first = value.charAt(0);
    let kind: Token['kind'] = 'mark';
    if (first >= '0' && first <= '9') {
      kind = 'digits';
    } else if (first.toLowerCase() !== first.toUpperCase()) {
      kind = 'word';
    }
    return { value, lower: value.toLowerCase(), kind };
  });

const asRow = (text: string): Row => ({ text, lower: text.toLowerCase(), tokens: tokenize(text) });

const center = (box: OcrBox) => (box.top + box.bottom) / 2;

const hasBox = (line: OcrLine): line is BoxedLine => line.box !== undefined && line.box !== null;

const sameRow = (anchor: OcrBox, box: OcrBox) =>
  Math.abs(center(anchor) - center(box)) <=
  Math.min(box.bottom - box.top, anchor.bottom - anchor.top) * ROW_OVERLAP;

const groupRows = (lines: BoxedLine[]) => {
  const groups: BoxedLine[][] = [];
  for (const line of lines.toSorted((a, b) => center(a.box) - center(b.box))) {
    const last = groups.at(-1);
    const anchor = last?.at(0)?.box;
    if (last !== undefined && anchor !== undefined && sameRow(anchor, line.box)) {
      last.push(line);
    } else {
      groups.push([line]);
    }
  }
  return groups.map((group) =>
    asRow(
      group
        .toSorted((a, b) => a.box.left - b.box.left)
        .map((line) => line.text.trim())
        .join(' '),
    ),
  );
};

const toRows = (lines: OcrLine[]): Row[] => {
  const usable = lines.filter((line) => line.text.trim() !== '');
  const boxed = usable.filter(hasBox);
  return boxed.length === usable.length
    ? groupRows(boxed)
    : usable.map((line) => asRow(line.text.trim()));
};

const isDigits = (token: Token | undefined, maxLength = Infinity): token is Token =>
  token?.kind === 'digits' && token.value.length <= maxLength;

const readNumber = (tokens: Token[], start: number) => {
  const first = tokens.at(start);
  if (!isDigits(first)) {
    return null;
  }
  let integer = first.value;
  let index = start + 1;
  for (;;) {
    const group = tokens.at(index + 1);
    if (tokens.at(index)?.value !== ',' || !isDigits(group)) {
      break;
    }
    integer += group.value;
    index += 2;
  }
  const decimals = tokens.at(index + 1);
  if (tokens.at(index)?.value === '.' && isDigits(decimals, MAX_DECIMALS)) {
    return { value: Number(`${integer}.${decimals.value}`), end: index + 2 };
  }
  return { value: Number(integer), end: index };
};

const isCurrency = (token: Token | undefined) =>
  token !== undefined && (token.value === '₹' || token.lower === 'rs' || token.lower === 'inr');

const isMinus = (token: Token | undefined) => token?.value === '-' || token?.value === '−';

const amountsIn = (tokens: Token[]): Found[] =>
  tokens.flatMap((token, index) => {
    if (!isCurrency(token)) {
      return [];
    }
    const numberStart =
      token.lower === 'rs' && tokens.at(index + 1)?.value === '.' ? index + 2 : index + 1;
    const found = readNumber(tokens, numberStart);
    return found === null
      ? []
      : [
          {
            value: found.value,
            start: index,
            end: found.end,
            negative: isMinus(tokens.at(index - 1)),
          },
        ];
  });

const trailingNumber = (tokens: Token[]) => {
  for (let start = tokens.length - 1; start >= 0; start -= 1) {
    const before = tokens.at(start - 1);
    if (
      isDigits(tokens.at(start)) &&
      before?.value !== ',' &&
      before?.value !== '.' &&
      !isDigits(before)
    ) {
      const found = readNumber(tokens, start);
      return found !== null && found.end === tokens.length && !isMinus(before) ? found.value : null;
    }
  }
  return null;
};

const rowAmount = (row: Row) => {
  const marked = amountsIn(row.tokens).filter((found) => !found.negative);
  return marked.at(-1)?.value ?? trailingNumber(row.tokens);
};

const amountOnly = (row: Row | undefined) => {
  if (row === undefined) {
    return null;
  }
  const found = amountsIn(row.tokens);
  const only = found.at(0);
  const leading = row.tokens.at(0)?.value === '+' ? 1 : 0;
  return only !== undefined &&
    found.length === 1 &&
    !only.negative &&
    only.start === leading &&
    only.end === row.tokens.length
    ? only.value
    : null;
};

const isTotalRow = (row: Row, label: string) =>
  row.lower.includes(label) && !NOT_TOTAL.some((skip) => row.lower.includes(skip));

const totalAmount = (rows: Row[]) => {
  for (const label of TOTAL_LABELS) {
    const candidates = [...rows.entries()].filter(([, row]) => isTotalRow(row, label));
    for (const [index, row] of candidates.toReversed()) {
      const amount = rowAmount(row) ?? amountOnly(rows.at(index + 1));
      if (amount !== null && amount > 0) {
        return amount;
      }
    }
  }
  return null;
};

const headerAmount = (rows: Row[]) => {
  for (const row of rows) {
    if (row.tokens.some((token) => token.lower === 'item' || token.lower === 'items')) {
      const amount = amountsIn(row.tokens)
        .filter((found) => !found.negative)
        .at(-1);
      if (amount !== undefined) {
        return amount.value;
      }
    }
  }
  return null;
};

const largestAmount = (rows: Row[]) => {
  const all = rows.flatMap((row) =>
    amountsIn(row.tokens)
      .filter((found) => !found.negative)
      .map((found) => found.value),
  );
  return all.length === 0 ? null : Math.max(...all);
};

const pad = (value: number) => String(value).padStart(DATE_PART_WIDTH, '0');

const isoDate = (year: number, month: number, day: number) =>
  `${String(year)}-${pad(month)}-${pad(day)}`;

const fullYear = (raw: string) => {
  const value = Number(raw);
  return value < TWO_DIGIT_YEAR ? TWO_DIGIT_YEAR_BASE + value : value;
};

const validDate = (day: number, month: number | undefined): month is number =>
  month !== undefined && month >= 1 && month <= MONTHS_IN_YEAR && day >= 1 && day <= MAX_DAY;

const inferYear = (month: number, day: number, reference: string) => {
  const year = Number(reference.slice(0, YEAR_DIGITS));
  const candidate = isoDate(year, month, day);
  return candidate > reference ? isoDate(year - 1, month, day) : candidate;
};

const isYear = (tokens: Token[], index: number) => {
  const token = tokens.at(index);
  return (
    isDigits(token) &&
    (token.value.length === YEAR_DIGITS || token.value.length === SHORT_YEAR_DIGITS) &&
    tokens.at(index + 1)?.value !== ':'
  );
};

const skipOrdinal = (tokens: Token[], index: number) =>
  ORDINALS.has(tokens.at(index)?.lower ?? '') ? index + 1 : index;

const yearAfter = (tokens: Token[], index: number) => {
  let cursor = index;
  while (YEAR_SEPARATORS.has(tokens.at(cursor)?.value ?? '')) {
    cursor += 1;
  }
  return isYear(tokens, cursor) ? (tokens.at(cursor)?.value ?? null) : null;
};

const isoAt = (tokens: Token[], index: number) => {
  const year = tokens.at(index);
  const month = tokens.at(index + 2);
  const day = tokens.at(index + THIRD_PART);
  if (
    isDigits(year) &&
    year.value.length === YEAR_DIGITS &&
    tokens.at(index + 1)?.value === '-' &&
    tokens.at(index + SECOND_SEPARATOR)?.value === '-' &&
    isDigits(month, MAX_DAY_DIGITS) &&
    isDigits(day, MAX_DAY_DIGITS) &&
    validDate(Number(day.value), Number(month.value))
  ) {
    return isoDate(Number(year.value), Number(month.value), Number(day.value));
  }
  return null;
};

const numericAt = (tokens: Token[], index: number) => {
  const day = tokens.at(index);
  const separator = tokens.at(index + 1)?.value ?? '';
  const month = tokens.at(index + 2);
  const yearIndex = index + THIRD_PART;
  const year = tokens.at(yearIndex);
  if (
    isDigits(day, MAX_DAY_DIGITS) &&
    isDigits(month, MAX_DAY_DIGITS) &&
    DATE_SEPARATORS.has(separator) &&
    tokens.at(index + SECOND_SEPARATOR)?.value === separator &&
    year !== undefined &&
    isYear(tokens, yearIndex) &&
    validDate(Number(day.value), Number(month.value))
  ) {
    return isoDate(fullYear(year.value), Number(month.value), Number(day.value));
  }
  return null;
};

const dayMonthAt = (tokens: Token[], index: number, reference: string) => {
  const day = tokens.at(index);
  if (!isDigits(day, MAX_DAY_DIGITS)) {
    return null;
  }
  let cursor = skipOrdinal(tokens, index + 1);
  if (tokens.at(cursor)?.value === '-') {
    cursor += 1;
  }
  const month = MONTHS.get(tokens.at(cursor)?.lower ?? '');
  if (!validDate(Number(day.value), month)) {
    return null;
  }
  const year = yearAfter(tokens, cursor + 1);
  return year === null
    ? inferYear(month, Number(day.value), reference)
    : isoDate(fullYear(year), month, Number(day.value));
};

const monthDayAt = (tokens: Token[], index: number, reference: string) => {
  const month = MONTHS.get(tokens.at(index)?.lower ?? '');
  const dayIndex = tokens.at(index + 1)?.value === '.' ? index + 2 : index + 1;
  const day = tokens.at(dayIndex);
  if (!isDigits(day, MAX_DAY_DIGITS) || !validDate(Number(day.value), month)) {
    return null;
  }
  const after = skipOrdinal(tokens, dayIndex + 1);
  const yearIndex = tokens.at(after)?.value === ',' ? after + 1 : after;
  const year = tokens.at(yearIndex);
  return isYear(tokens, yearIndex) && year?.value.length === YEAR_DIGITS
    ? isoDate(Number(year.value), month, Number(day.value))
    : inferYear(month, Number(day.value), reference);
};

const dateIn = (tokens: Token[], reference: string) => {
  for (let index = 0; index < tokens.length; index += 1) {
    const date =
      isoAt(tokens, index) ??
      numericAt(tokens, index) ??
      dayMonthAt(tokens, index, reference) ??
      monthDayAt(tokens, index, reference);
    if (date !== null) {
      return date;
    }
  }
  return null;
};

const toHours = (hours: number, meridiem: string | undefined) => {
  if (meridiem === 'pm' && hours < HOURS_PER_HALF_DAY) {
    return hours + HOURS_PER_HALF_DAY;
  }
  return meridiem === 'am' && hours === HOURS_PER_HALF_DAY ? 0 : hours;
};

const timeIn = (tokens: Token[]) => {
  for (let index = 0; index < tokens.length; index += 1) {
    const hourToken = tokens.at(index);
    const minuteToken = tokens.at(index + 2);
    if (
      isDigits(hourToken, MAX_DAY_DIGITS) &&
      tokens.at(index + 1)?.value === ':' &&
      isDigits(minuteToken, MAX_DAY_DIGITS)
    ) {
      let after = index + SECOND_SEPARATOR;
      if (tokens.at(after)?.value === ':') {
        after += 2;
      }
      const hours = toHours(Number(hourToken.value), tokens.at(after)?.lower);
      return `${pad(hours)}:${minuteToken.value.padStart(DATE_PART_WIDTH, '0')}`;
    }
  }
  return null;
};

const dateAndTime = (rows: Row[], reference: string) => {
  const ranked = DATE_CONTEXT.flatMap((word) => rows.filter((row) => row.lower.includes(word)));
  for (const row of [...ranked, ...rows]) {
    const date = dateIn(row.tokens, reference);
    if (date !== null) {
      return { date, time: timeIn(row.tokens) };
    }
  }
  for (const row of ranked) {
    const time = timeIn(row.tokens);
    if (time !== null) {
      return { date: null, time };
    }
  }
  return { date: null, time: null };
};

const isMask = (token: Token | undefined) =>
  token !== undefined &&
  ((token.kind === 'word' &&
    [...token.lower].every((char) => char === 'x') &&
    token.value.length >= MIN_MASK) ||
    MASK_MARKS.has(token.value));

const cardIn = (tokens: Token[]) => {
  for (let index = 0; index < tokens.length; index += 1) {
    const token = tokens.at(index);
    const masked = isMask(token) && (token?.kind === 'word' || isMask(tokens.at(index + 1)));
    if (masked || token?.lower === 'ending') {
      let cursor = index + 1;
      while (isMask(tokens.at(cursor)) || ['-', 'in'].includes(tokens.at(cursor)?.lower ?? '')) {
        cursor += 1;
      }
      const digits = tokens.at(cursor);
      if (isDigits(digits) && digits.value.length === CARD_DIGITS) {
        return digits.value;
      }
    }
  }
  return null;
};

const referenceDigits = (row: Row | undefined) =>
  row?.tokens.find((token) => isDigits(token) && token.value.length === REFERENCE_DIGITS)?.value ??
  null;

const referenceIn = (rows: Row[]) => {
  for (const [index, row] of rows.entries()) {
    const words = new Set(row.tokens.map((token) => token.lower));
    if (
      [...REFERENCE_WORDS].some((word) => words.has(word)) ||
      (words.has('transaction') && words.has('id'))
    ) {
      const found = referenceDigits(row) ?? referenceDigits(rows.at(index + 1));
      if (found !== null) {
        return found;
      }
    }
  }
  return null;
};

const isStamp = (value: string | undefined, length: number): value is string =>
  value?.length === length && [...value].every((char) => char >= '0' && char <= '9');

const stampPart = (value: string, from: number) => value.slice(from, from + DATE_PART_WIDTH);

const fromFileName = (fileName: string | null | undefined) => {
  const name = fileName ?? '';
  const dot = name.lastIndexOf('.');
  const parts = (dot === -1 ? name : name.slice(0, dot)).split(/[_-]/u);
  const stampDate = parts.at(1);
  const stampTime = parts.at(2);
  if (
    parts.at(0)?.toLowerCase() !== 'screenshot' ||
    !isStamp(stampDate, STAMP_DATE_DIGITS) ||
    !isStamp(stampTime, STAMP_TIME_DIGITS)
  ) {
    return { capturedAt: null, app: null };
  }
  const date = `${stampDate.slice(0, YEAR_DIGITS)}-${stampPart(stampDate, YEAR_DIGITS)}-${stampPart(stampDate, YEAR_DIGITS + DATE_PART_WIDTH)}`;
  const time = `${stampPart(stampTime, 0)}:${stampPart(stampTime, DATE_PART_WIDTH)}`;
  const app = parts.slice(STAMP_PARTS).join(' ').trim();
  return { capturedAt: `${date}T${time}`, app: app === '' ? null : app };
};

const merchantIn = (rows: Row[]) => {
  const words = new Set(rows.flatMap((row) => row.tokens.map((token) => token.lower)));
  const text = rows.map((row) => row.lower).join(' ');
  return (
    MERCHANT_NAMES.find(([name]) => text.includes(name))?.at(1) ??
    KNOWN_MERCHANTS.find((merchant) => words.has(merchant.toLowerCase())) ??
    null
  );
};

const wordsTotal = (rows: Row[]) => {
  const amounts = [...rows.entries()].flatMap(([index, row]) => {
    if (!row.lower.includes('in words') && !row.lower.includes('amount in')) {
      return [];
    }
    const amount = amountInWords(row.text) ?? amountInWords(rows.at(index + 1)?.text ?? '');
    return amount === null ? [] : [amount];
  });
  if (amounts.length === 0) {
    return null;
  }
  const paise = amounts.reduce((total, amount) => total + Math.round(amount * PAISE_PER_RUPEE), 0);
  return paise / PAISE_PER_RUPEE;
};

export const readAttachment = (input: ReadInput): AttachmentReading => {
  const rows = toRows(input.lines);
  const file = fromFileName(input.fileName);
  const capturedAt = file.capturedAt ?? input.capturedAt ?? null;
  const reference = (capturedAt ?? input.today).slice(0, ISO_DATE_LENGTH);
  const { date, time } = dateAndTime(rows, reference);
  return {
    amount: wordsTotal(rows) ?? totalAmount(rows) ?? headerAmount(rows) ?? largestAmount(rows),
    date,
    time,
    cardLast4: rows.map((row) => cardIn(row.tokens)).find((card) => card !== null) ?? null,
    reference: referenceIn(rows),
    merchant: file.app ?? merchantIn(rows),
    capturedAt,
  };
};
