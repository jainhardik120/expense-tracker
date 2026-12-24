import { SpanStatusCode, trace } from '@opentelemetry/api';
import { initTRPC, TRPCError } from '@trpc/server';
import { verifyJwsAccessToken, type JWTPayload } from 'better-auth';
import { eq } from 'drizzle-orm';
import superjson from 'superjson';
import { treeifyError, ZodError } from 'zod';

import { user } from '@/db/auth-schema';
import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { getBaseUrl } from '@/lib/get-base-url';
import { instrumentedFunction } from '@/lib/instrumentation';
import logger from '@/lib/logger';

import type { FetchCreateContextFnOptions } from '@trpc/server/adapters/fetch';
import type { OpenApiMeta } from 'trpc-to-openapi';

const FAILED_QUERY_PREFIX = 'Failed query';
const HIDDEN_ERROR_MESSAGE = 'Something went wrong on our side. Try again.';

export const publicErrorMessage = (message: string, cause: unknown): string => {
  if (cause instanceof ZodError) {
    return cause.issues.map((issue) => issue.message).join('. ');
  }
  return message.startsWith(FAILED_QUERY_PREFIX) ? HIDDEN_ERROR_MESSAGE : message;
};

const t = initTRPC
  .meta<OpenApiMeta>()
  .context<() => Context>()
  .create({
    transformer: superjson,
    errorFormatter: ({ shape, error }) => ({
      ...shape,
      message: publicErrorMessage(error.message, error.cause),
      data: {
        ...shape.data,
        zodError: error.cause instanceof ZodError ? treeifyError(error.cause) : null,
      },
    }),
  });

const timingMiddleware = t.middleware(async ({ next, path, type }) => {
  const start = Date.now();
  const result = await trace.getTracer('expense-tracker').startActiveSpan(path, async (span) => {
    span.setAttributes({ 'trpc.path': path, 'trpc.type': type });
    try {
      const outcome = await next();
      if (!outcome.ok) {
        span.recordException(outcome.error);
        span.setAttribute('trpc.error_code', outcome.error.code);
        span.setStatus({ code: SpanStatusCode.ERROR, message: outcome.error.message });
      }
      return outcome;
    } finally {
      span.end();
    }
  });
  const durationMs = Date.now() - start;
  logger.info(`TRPC ${path} took ${durationMs}ms to execute`, { path, durationMs, ok: result.ok });
  return result;
});

export const createTRPCContext = (opts: {
  headers: Headers;
  baseUrl?: string;
  setHeader: (key: string, value: string) => Promise<void>;
}) => {
  return {
    db: db,
    ...opts,
  };
};

type Context = Awaited<ReturnType<typeof createTRPCContext>>;

export const createTRPCContextNext = async (
  { req }: FetchCreateContextFnOptions,
  setHeader: Context['setHeader'],
): Promise<Context> => {
  return {
    db: db,
    headers: req.headers,
    baseUrl: `${req.headers.get('x-forwarded-proto') ?? 'http'}://${req.headers.get('host')}`,
    setHeader,
  };
};

export const { createCallerFactory } = t;

export const createTRPCRouter = t.router;

const getUser = instrumentedFunction('getUser', async (ctx: Context) => {
  const { headers } = ctx;
  const authHeader = headers.get('Authorization');
  if (authHeader !== null) {
    const accessToken = authHeader.startsWith('Bearer ')
      ? authHeader.replace('Bearer ', '')
      : authHeader;
    let payload: JWTPayload | undefined;
    try {
      payload = await verifyJwsAccessToken(accessToken, {
        verifyOptions: {
          issuer: `${ctx.baseUrl ?? getBaseUrl()}/api/auth`,
          audience: `${ctx.baseUrl ?? getBaseUrl()}/api/external`,
        },
        jwksFetch: `${ctx.baseUrl ?? getBaseUrl()}/api/auth/jwks`,
      });
    } catch {
      return;
    }
    const userId = payload.sub;
    if (userId === undefined) {
      return;
    }
    const dbUsers = await ctx.db.select().from(user).where(eq(user.id, userId)).limit(1);
    if (dbUsers.length === 0) {
      return;
    }
    return dbUsers[0];
  }
  const { response: session, headers: returnedHeaders } = await auth.api.getSession({
    headers,
    returnHeaders: true,
  });
  const setCookie = returnedHeaders.get('set-cookie');
  if (setCookie !== null) {
    await ctx.setHeader('set-cookie', setCookie);
  }
  if (session === null) {
    return;
  }
  return session.user;
});

const userPromiseByContext = new WeakMap<Context, ReturnType<typeof getUser>>();

const getRequestUser = (ctx: Context): ReturnType<typeof getUser> => {
  const existing = userPromiseByContext.get(ctx);
  if (existing !== undefined) {
    return existing;
  }
  const userPromise = getUser(ctx);
  userPromiseByContext.set(ctx, userPromise);
  return userPromise;
};

export const protectedProcedure = t.procedure.use(timingMiddleware).use(async ({ ctx, next }) => {
  const user = await getRequestUser(ctx);
  if (user === undefined) {
    throw new TRPCError({ code: 'UNAUTHORIZED' });
  }
  return next({
    ctx: {
      ...ctx,
      user,
    },
  });
});

export const adminProcedure = t.procedure.use(timingMiddleware).use(async ({ ctx, next }) => {
  const user = await getRequestUser(ctx);
  if (user?.role !== 'admin') {
    throw new TRPCError({ code: 'UNAUTHORIZED' });
  }
  return next({
    ctx: {
      ...ctx,
      user,
    },
  });
});
