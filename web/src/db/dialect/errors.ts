const DUPLICATE = 'UNIQUE constraint failed';

export const isDuplicateError = (error: unknown): boolean =>
  error instanceof Error && (error.message.includes(DUPLICATE) || isDuplicateError(error.cause));
