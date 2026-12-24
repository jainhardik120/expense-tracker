const MINUTE = 60_000;
const DAY = 86_400_000;
const FIRST_YEAR = 2000;
const LAST_YEAR = 2045;

export type OffsetChange = { from: number; offset: number };

const formatters = new Map<string, Intl.DateTimeFormat>();

const formatterFor = (timeZone: string) => {
  const existing = formatters.get(timeZone);
  if (existing !== undefined) {
    return existing;
  }
  const created = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  });
  formatters.set(timeZone, created);
  return created;
};

const offsetAt = (timeZone: string, instant: number) => {
  const parts = Object.fromEntries(
    formatterFor(timeZone)
      .formatToParts(instant)
      .map(({ type, value }) => [type, Number(value)]),
  );
  return (
    Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) -
    instant
  );
};

const findChange = (timeZone: string, start: number, end: number) => {
  const before = offsetAt(timeZone, start);
  let low = start;
  let high = end;
  while (high - low > MINUTE) {
    const middle = low + Math.floor((high - low) / (2 * MINUTE)) * MINUTE;
    if (offsetAt(timeZone, middle) === before) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return high;
};

const cache = new Map<string, OffsetChange[]>();

export const offsetChanges = (timeZone: string): OffsetChange[] => {
  const cached = cache.get(timeZone);
  if (cached !== undefined) {
    return cached;
  }
  const start = Date.UTC(FIRST_YEAR, 0, 1);
  const end = Date.UTC(LAST_YEAR, 0, 1);
  const changes: OffsetChange[] = [{ from: start, offset: offsetAt(timeZone, start) }];
  for (let instant = start; instant < end; instant += DAY) {
    const next = offsetAt(timeZone, instant + DAY);
    if (next !== changes[changes.length - 1].offset) {
      changes.push({ from: findChange(timeZone, instant, instant + DAY), offset: next });
    }
  }
  cache.set(timeZone, changes);
  return changes;
};
