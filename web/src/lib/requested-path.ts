export const REQUESTED_PATH_HEADER = 'x-requested-path';

export const signInPath = (requested: string | null) =>
  requested === null || requested === '/'
    ? '/home'
    : `/auth/login?redirect=${encodeURIComponent(requested)}`;
