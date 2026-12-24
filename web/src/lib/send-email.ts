import type { AccountEmailKind } from '@/emails/account-email';
import { awsFetch } from '@/lib/aws';
import { env } from '@/lib/env';
import { instrumentedFunction } from '@/lib/instrumentation';

export const sendAccountEmail = instrumentedFunction(
  'sendAccountEmail',
  async (kind: AccountEmailKind, to: string, name: string, linkOrCode: string) => {
    const [{ render }, { AccountEmail, accountEmailSubject }] = await Promise.all([
      import('@react-email/components'),
      import('@/emails/account-email'),
    ]);
    const body = AccountEmail({ kind, name, linkOrCode });
    await awsFetch(
      'ses',
      `https://email.${env.AWS_REGION}.amazonaws.com/v2/email/outbound-emails`,
      {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          FromEmailAddress: env.EMAIL_SENDER_ADDRESS,
          Destination: { ToAddresses: [to] },
          Content: {
            Simple: {
              Subject: { Data: accountEmailSubject(kind) },
              Body: {
                Html: { Data: await render(body) },
                Text: { Data: await render(body, { plainText: true }) },
              },
            },
          },
        }),
      },
    );
  },
);
