import {
  Body,
  Button,
  Container,
  Head,
  Html,
  Link,
  pixelBasedPreset,
  Preview,
  Section,
  Tailwind,
  Text,
} from '@react-email/components';

const CONTENT = {
  verify: {
    subject: 'Verify your email',
    intro: 'Confirm this email address to finish setting up your Expense Tracker account.',
    button: 'Verify email',
    outro: 'If you did not create this account, you can ignore this email.',
  },
  reset: {
    subject: 'Reset your password',
    intro:
      'Someone asked to change the password of your Expense Tracker account. If it was you, choose a new one here.',
    button: 'Reset password',
    outro: 'If you did not ask for this, ignore this email. Your password stays the same.',
  },
  code: {
    subject: 'Your sign-in code',
    intro: 'Enter this code to finish signing in to Expense Tracker.',
    button: null,
    outro: 'If you are not signing in, change your password. Never share this code with anyone.',
  },
} as const;

export type AccountEmailKind = keyof typeof CONTENT;

export const accountEmailSubject = (kind: AccountEmailKind) => CONTENT[kind].subject;

export const AccountEmail = ({
  kind,
  name,
  linkOrCode,
}: {
  kind: AccountEmailKind;
  name: string;
  linkOrCode: string;
}) => {
  const { subject, intro, button, outro } = CONTENT[kind];
  return (
    <Html lang="en">
      <Head>
        <title>{subject}</title>
      </Head>
      <Tailwind config={{ presets: [pixelBasedPreset] }}>
        <Body className="mx-auto my-auto bg-white px-2 font-sans">
          <Preview>{intro}</Preview>
          <Container className="mx-auto my-[40px] max-w-[465px] rounded border border-solid border-[#eaeaea] p-[20px]">
            <Section>
              <Text>Hi {name},</Text>
              <Text>{intro}</Text>
              {button === null ? (
                <Text className="text-[28px] font-semibold tracking-[6px]">{linkOrCode}</Text>
              ) : (
                <>
                  <Button
                    className="rounded bg-[#000000] px-5 py-3 text-center text-[14px] font-semibold text-white no-underline"
                    href={linkOrCode}
                  >
                    {button}
                  </Button>
                  <Text className="text-[12px] text-[#666666]">
                    If the button does not work, open this link:{' '}
                    <Link className="break-all" href={linkOrCode}>
                      {linkOrCode}
                    </Link>
                  </Text>
                </>
              )}
              <Text>{outro}</Text>
            </Section>
          </Container>
        </Body>
      </Tailwind>
    </Html>
  );
};
