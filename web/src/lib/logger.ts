import { env } from '@/lib/env';

const LEVELS = ['error', 'warn', 'info', 'debug'] as const;

type Level = (typeof LEVELS)[number];

const threshold = LEVELS.indexOf(
  env.LOG_LEVEL ?? (env.NODE_ENV === 'development' ? 'debug' : 'info'),
);

const isEnabled = (level: Level) => LEVELS.indexOf(level) <= threshold;

const write =
  (level: Level) =>
  (message: string, details: Record<string, unknown> = {}) => {
    if (isEnabled(level)) {
      // eslint-disable-next-line no-console
      console[level]({ level, message, ...details });
    }
  };

const logger = {
  error: write('error'),
  warn: write('warn'),
  info: write('info'),
  debug: write('debug'),
  isDebugEnabled: () => isEnabled('debug'),
};

export default logger;
