import { awsFetch } from '@/lib/aws';
import { env } from '@/lib/env';
import { instrumentedFunction } from '@/lib/instrumentation';

export const sendAccountEmail = instrumentedFunction(
  'sendAccountEmail',
  async (to: string, subject: string, name: string, linkOrCode: string) => {
    const [{ render }, { default: ResetPasswordEmail }] = await Promise.all([
      import('@react-email/components'),
      import('@/emails/reset-password'),
    ]);
    const body = ResetPasswordEmail({ userFirstname: name, resetPasswordLink: linkOrCode });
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
              Subject: { Data: subject },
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
