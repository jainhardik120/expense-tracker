import { apiKey } from '@better-auth/api-key';
import { oauthProvider } from '@better-auth/oauth-provider';
import { passkey } from '@better-auth/passkey';
import { betterAuth } from 'better-auth';
import { drizzleAdapter } from 'better-auth/adapters/drizzle';
import { createAuthMiddleware } from 'better-auth/api';
import { admin, twoFactor, jwt } from 'better-auth/plugins';

import * as schema from '@/db/auth-schema';
import { authProvider } from '@/db/dialect';
import ResetPasswordEmail from '@/emails/reset-password';
import { db } from '@/lib/db';
import { env } from '@/lib/env';
import { sendSESEmail } from '@/lib/send-email';

import { getBaseUrl } from './get-base-url';
import { recoverRotatedRefreshToken } from './oauth-refresh-recovery';

const COOKIE_CACHE_MAX_AGE_MINUTES = 5;
const SECONDS_PER_MINUTE = 60;

const oauthResources = [
  `${getBaseUrl()}/api/external`,
  getBaseUrl(),
  ...(env.NODE_ENV === 'development'
    ? [
        'https://local-dev-mac.hardikja.in',
        'https://local-dev-mac.hardikja.in/api/external',
        'https://local-dev.hardikja.in',
        'https://local-dev.hardikja.in/api/external',
      ]
    : []),
];

const oauthPlugin = oauthProvider({
  loginPage: '/auth/login',
  consentPage: '/auth/consent',
  enforcePerClientResources: false,
  resources: oauthResources,
});

const initOAuthProvider = oauthPlugin.init;
oauthPlugin.init = async (ctx) => {
  oauthPlugin.options.resources = [];
  try {
    return await initOAuthProvider(ctx);
  } finally {
    oauthPlugin.options.resources = oauthResources;
  }
};

export const auth = betterAuth({
  appName: 'Expense Tracker',
  hooks: {
    before: createAuthMiddleware(async (ctx) => {
      await recoverRotatedRefreshToken(ctx);
    }),
  },
  plugins: [
    jwt({
      disableSettingJwtHeader: true,
    }),
    passkey({
      rpID: env.NODE_ENV === 'development' ? 'localhost' : undefined,
    }),
    twoFactor({
      otpOptions: {
        sendOTP: async ({ user, otp }) => {
          await sendSESEmail(
            [user.email],
            'Enter OTP',
            ResetPasswordEmail({ userFirstname: user.name, resetPasswordLink: otp }),
          );
        },
      },
    }),
    apiKey(),
    admin(),
    oauthPlugin,
  ],
  database: drizzleAdapter(db, {
    provider: authProvider,
    schema,
  }),
  session: {
    cookieCache: {
      enabled: true,
      maxAge: COOKIE_CACHE_MAX_AGE_MINUTES * SECONDS_PER_MINUTE,
    },
    storeSessionInDatabase: true,
  },
  emailVerification: {
    sendOnSignIn: true,
    sendOnSignUp: true,
    autoSignInAfterVerification: true,
    sendVerificationEmail: async ({ user, url }) => {
      await sendSESEmail(
        [user.email],
        'Verify your email',
        ResetPasswordEmail({ userFirstname: user.name, resetPasswordLink: url }),
      );
    },
  },
  emailAndPassword: {
    enabled: true,
    requireEmailVerification: true,
    sendResetPassword: async ({ user, url }) => {
      await sendSESEmail(
        [user.email],
        'Reset your password',
        ResetPasswordEmail({ userFirstname: user.name, resetPasswordLink: url }),
      );
    },
  },
  trustedOrigins: [
    ...(env.NODE_ENV === 'development'
      ? [
          'http://localhost:3000',
          'https://local-dev-mac.hardikja.in',
          'https://local-dev.hardikja.in',
        ]
      : []),
    ...(process.env.VERCEL_URL === undefined ? [] : [`https://${process.env.VERCEL_URL}`]),
    ...(env.AUTH_TRUSTED_ORIGINS ?? '')
      .split(',')
      .map((origin) => origin.trim())
      .filter((origin) => origin !== ''),
  ],
  socialProviders: {
    github: {
      clientId: env.GITHUB_CLIENT_ID,
      clientSecret: env.GITHUB_CLIENT_SECRET,
    },
  },
});

type SessionResult = Awaited<ReturnType<typeof auth.api.getSession>>;
export type Session = Extract<SessionResult, { user: object; session: object }>;
