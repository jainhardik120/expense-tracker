import type { DatabaseBinding } from './binding';

type HttpDatabase = { accountId: string; databaseId: string; token: string };

type Statement = { sql: string; params: unknown[] };

type HttpResponse<T> = {
  success: boolean;
  errors: { message: string }[];
  result: { results: T }[];
};

export const httpDatabaseFromEnv = (): HttpDatabase | null => {
  const accountId = process.env['CLOUDFLARE_ACCOUNT_ID'];
  const databaseId = process.env['CLOUDFLARE_DATABASE_ID'];
  const token = process.env['CLOUDFLARE_API_TOKEN'];
  return accountId === undefined || databaseId === undefined || token === undefined
    ? null
    : { accountId, databaseId, token };
};

export const createHttpBinding = (database: HttpDatabase): DatabaseBinding => {
  const send = async <T>(path: 'query' | 'raw', body: object) => {
    const response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${database.accountId}/d1/database/${database.databaseId}/${path}`,
      {
        method: 'POST',
        headers: {
          authorization: `Bearer ${database.token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(body),
        cache: 'no-store',
      },
    );
    const payload = (await response.json()) as HttpResponse<T>;
    if (!payload.success) {
      throw new Error(`D1_ERROR: ${payload.errors.map(({ message }) => message).join('; ')}`);
    }
    return payload.result;
  };

  const createStatement = (statement: Statement) => {
    const query = async () => (await send<unknown[]>('query', statement)).at(0);
    return {
      ...statement,
      all: query,
      run: query,
      raw: async () =>
        (await send<{ rows: unknown[] }>('raw', statement)).at(0)?.results.rows ?? [],
      first: async () => (await query())?.results.at(0) ?? null,
    };
  };

  return {
    prepare: (sql) => ({
      ...createStatement({ sql, params: [] }),
      bind: (...params) => createStatement({ sql, params }),
    }),
    batch: (statements) =>
      send('query', {
        batch: (statements as unknown as Statement[]).map(({ sql, params }) => ({ sql, params })),
      }),
  };
};
