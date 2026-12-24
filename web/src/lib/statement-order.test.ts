import { describe, expect, it } from 'vitest';

import { movedItem, timeBetween } from './statement-order';

const at = (time: string) => new Date(`2026-12-24T${time}Z`);

describe('timeBetween', () => {
  it('lands a minute before the later row when there is room', () => {
    expect(timeBetween(at('10:00:00'), at('08:00:00'))).toEqual(at('09:59:00'));
  });

  it('splits a short gap so the row stays between its neighbours', () => {
    expect(timeBetween(at('10:00:40'), at('10:00:00'))).toEqual(at('10:00:20'));
  });

  it('goes just past the row at either end of the list', () => {
    expect(timeBetween(undefined, at('10:00:00'))).toEqual(at('10:01:00'));
    expect(timeBetween(at('10:00:00'), undefined)).toEqual(at('09:59:00'));
  });

  it('gives up when both rows share a time', () => {
    expect(timeBetween(at('10:00:00'), at('10:00:00'))).toBeNull();
  });
});

describe('movedItem', () => {
  const rows = ['a', 'b', 'c', 'd'].map((id) => ({ id }));

  it('finds the row that travelled furthest', () => {
    const [a, b, c, d] = rows;
    expect(movedItem(rows, [b, c, d, a])).toEqual({ item: a, index: 3 });
    expect(movedItem(rows, [d, a, b, c])).toEqual({ item: d, index: 0 });
  });

  it('finds nothing when the order is unchanged', () => {
    expect(movedItem(rows, rows)).toBeNull();
  });
});
