import type { AttachmentReading } from '@/db/attributes';

export type CandidateFacts = {
  day: string;
  time: string | null;
  amount: number;
  text: string;
  cardLast4: string | null;
  reference: string | null;
  kind: string | null;
  paidTogether: boolean;
};

export type Scored = { score: number; reasons: string[] };

const DAY_MS = 86_400_000;
const AMOUNT_TOLERANCE = 0.005;
const ISO_DATE_LENGTH = 10;

const POINTS = {
  amount: 50,
  roundedAmount: 45,
  paidTogether: 15,
  notPurchase: -25,
  sameDay: 30,
  nextDay: 20,
  nearDay: 10,
  capturedSoon: 15,
  capturedWeek: 10,
  capturedMonth: 5,
  merchant: 20,
  card: 15,
  reference: 100,
  sameTime: 20,
};

const NEAR_DAYS = 3;
const WEEK_DAYS = 7;
const MONTH_DAYS = 30;
const SUGGEST_SCORE = 65;
const SUGGEST_MARGIN = 15;
const TIME_WINDOW_MINUTES = 90;
const MINUTES_PER_HOUR = 60;
const HOURS_PER_DAY = 24;
const MIDNIGHT = '00:00';
const NOT_PURCHASES = new Set(['outside_transaction', 'self_transfer']);

const MERCHANT_ALIASES = new Map([
  ['blinkit', ['blink commerce', 'grofers']],
  ['swiggy', ['bundl technologies']],
  ['zomato', ['eternal limited']],
  ['zepto', ['kiranakart', 'geddit']],
]);

export const merchantNames = (merchant: string) => {
  const lower = merchant.toLowerCase();
  return [lower, ...(MERCHANT_ALIASES.get(lower) ?? [])];
};

const daysBetween = (from: string, to: string) =>
  Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / DAY_MS);

const datePoints = (facts: CandidateFacts, wanted: AttachmentReading): Scored => {
  if (wanted.date !== null) {
    const gap = Math.abs(daysBetween(wanted.date, facts.day));
    if (gap === 0) {
      return { score: POINTS.sameDay, reasons: ['Same day'] };
    }
    if (gap === 1) {
      return { score: POINTS.nextDay, reasons: ['1 day apart'] };
    }
    return gap <= NEAR_DAYS
      ? { score: POINTS.nearDay, reasons: [`${String(gap)} days apart`] }
      : { score: 0, reasons: [] };
  }
  if (wanted.capturedAt === null) {
    return { score: 0, reasons: [] };
  }
  const before = daysBetween(facts.day, wanted.capturedAt.slice(0, ISO_DATE_LENGTH));
  if (before < 0) {
    return { score: 0, reasons: [] };
  }
  if (before <= 1) {
    return { score: POINTS.capturedSoon, reasons: ['Just before the screenshot'] };
  }
  if (before <= WEEK_DAYS) {
    return { score: POINTS.capturedWeek, reasons: ['Week before the screenshot'] };
  }
  return before <= MONTH_DAYS
    ? { score: POINTS.capturedMonth, reasons: ['Month before the screenshot'] }
    : { score: 0, reasons: [] };
};

const minutesOf = (time: string) => {
  const [hours = '0', minutes = '0'] = time.split(':');
  return Number(hours) * MINUTES_PER_HOUR + Number(minutes);
};

const sameTime = (wanted: string | null, actual: string | null) => {
  if (wanted === null || actual === null || actual === MIDNIGHT) {
    return false;
  }
  const gap = Math.abs(minutesOf(wanted) - minutesOf(actual));
  return Math.min(gap, HOURS_PER_DAY * MINUTES_PER_HOUR - gap) <= TIME_WINDOW_MINUTES;
};

const amountPoints = (facts: CandidateFacts, wanted: AttachmentReading): Scored => {
  if (facts.paidTogether) {
    return { score: POINTS.paidTogether, reasons: ['Paid together with other orders'] };
  }
  if (wanted.amount === null) {
    return { score: 0, reasons: [] };
  }
  const actual = Math.abs(facts.amount);
  if (Math.abs(actual - wanted.amount) < AMOUNT_TOLERANCE) {
    return { score: POINTS.amount, reasons: ['Same amount'] };
  }
  return actual >= Math.floor(wanted.amount) && actual <= Math.ceil(wanted.amount)
    ? { score: POINTS.roundedAmount, reasons: ['Rounded amount'] }
    : { score: 0, reasons: [] };
};

export const scoreCandidate = (facts: CandidateFacts, wanted: AttachmentReading): Scored => {
  const parts: Scored[] = [];
  if (wanted.reference !== null && facts.reference === wanted.reference) {
    parts.push({ score: POINTS.reference, reasons: ['Same UPI reference'] });
  }
  parts.push(amountPoints(facts, wanted));
  if (facts.kind !== null && NOT_PURCHASES.has(facts.kind)) {
    parts.push({ score: POINTS.notPurchase, reasons: [] });
  }
  parts.push(datePoints(facts, wanted));
  if (sameTime(wanted.time, facts.time)) {
    parts.push({ score: POINTS.sameTime, reasons: ['Same time of day'] });
  }
  const text = facts.text.toLowerCase();
  if (
    wanted.merchant !== null &&
    merchantNames(wanted.merchant).some((name) => text.includes(name))
  ) {
    parts.push({ score: POINTS.merchant, reasons: [wanted.merchant] });
  }
  if (wanted.cardLast4 !== null && facts.cardLast4 === wanted.cardLast4) {
    parts.push({ score: POINTS.card, reasons: [`Card ${wanted.cardLast4}`] });
  }
  return {
    score: parts.reduce((total, part) => total + part.score, 0),
    reasons: parts.flatMap((part) => part.reasons),
  };
};

export const pickSuggestion = <T extends Scored>(candidates: T[]): T | null => {
  const sorted = candidates.toSorted((a, b) => b.score - a.score);
  const top = sorted.at(0);
  const second = sorted.at(1);
  if (top === undefined || top.score < SUGGEST_SCORE) {
    return null;
  }
  return second === undefined || top.score - second.score >= SUGGEST_MARGIN ? top : null;
};
