import { expect, test } from 'vitest';

import { chunkRows } from './insert-all';

test('splits by the number of values', () => {
  const rows = Array.from({ length: 1500 }, (_, id) => ({ id }));
  expect(chunkRows(rows).map((chunk) => chunk.length)).toStrictEqual([1000, 500]);
});

test('splits large rows by size and keeps every row in order', () => {
  const rows = Array.from({ length: 10 }, (_, id) => ({ id, text: 'x'.repeat(30_000) }));
  const chunks = chunkRows(rows);
  expect(chunks.map((chunk) => chunk.length)).toStrictEqual([3, 3, 3, 1]);
  expect(chunks.flat()).toStrictEqual(rows);
});

test('puts a row above the limit in an insert of its own', () => {
  const rows = [{ text: 'a' }, { text: 'x'.repeat(200_000) }, { text: 'b' }];
  expect(chunkRows(rows).map((chunk) => chunk.length)).toStrictEqual([1, 1, 1]);
});

test('has nothing to insert for no rows', () => {
  expect(chunkRows([])).toStrictEqual([]);
});
