type BoundStatement = {
  all: () => Promise<unknown>;
  raw: () => Promise<unknown[]>;
  run: () => Promise<unknown>;
  first: () => Promise<unknown>;
};

type PreparedStatement = BoundStatement & {
  bind: (...params: unknown[]) => BoundStatement;
};

export type DatabaseBinding = {
  prepare: (query: string) => PreparedStatement;
  batch: (statements: BoundStatement[]) => Promise<unknown[]>;
};

const MAX_BOUND_PARAMS = 100;

const QUOTED_OR_PLACEHOLDER = /'[^']*'|"[^"]*"|`[^`]*`|\?/g;

const toStored = (value: unknown) => {
  if (value instanceof Date) {
    return value.getTime();
  }
  if (typeof value === 'boolean') {
    return value ? 1 : 0;
  }
  return value ?? null;
};

const distinctParams = (params: unknown[]) => {
  const positions = new Map<unknown, number>();
  const slots = params.map((value) => {
    const existing = positions.get(value);
    if (existing !== undefined) {
      return existing;
    }
    positions.set(value, positions.size);
    return positions.size - 1;
  });
  return { values: [...positions.keys()], slots };
};

export const packParams = (query: string, params: unknown[]) => {
  const stored = params.map(toStored);
  if (stored.length <= MAX_BOUND_PARAMS) {
    return { query, params: stored };
  }
  const { values, slots } = distinctParams(stored);
  const fits = values.length <= MAX_BOUND_PARAMS;
  let index = 0;
  const packed = query.replaceAll(QUOTED_OR_PLACEHOLDER, (match) => {
    if (match !== '?') {
      return match;
    }
    const slot = slots.at(index) ?? 0;
    index += 1;
    return fits ? `?${slot + 1}` : `(?1->>${slot})`;
  });
  if (index !== stored.length) {
    throw new Error(`Expected ${stored.length} placeholders but found ${index}`);
  }
  return { query: packed, params: fits ? values : [JSON.stringify(values)] };
};

export const withPackedParams = (binding: DatabaseBinding): DatabaseBinding => ({
  prepare: (query) => {
    const statement = binding.prepare(query);
    return {
      all: () => statement.all(),
      raw: () => statement.raw(),
      run: () => statement.run(),
      first: () => statement.first(),
      bind: (...params) => {
        const packed = packParams(query, params);
        return (packed.query === query ? statement : binding.prepare(packed.query)).bind(
          ...packed.params,
        );
      },
    };
  },
  batch: (statements) => binding.batch(statements),
});
