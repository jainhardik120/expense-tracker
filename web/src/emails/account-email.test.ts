import { render } from '@react-email/components';
import { expect, test } from 'vitest';

import { AccountEmail, accountEmailSubject } from './account-email';

const LINK = 'https://example.com/confirm?token=abc';

test('the verification email asks to verify, not to reset a password', async () => {
  const html = await render(AccountEmail({ kind: 'verify', name: 'Asha', linkOrCode: LINK }));
  expect(accountEmailSubject('verify')).toBe('Verify your email');
  expect(html).toContain('Verify email');
  expect(html).toContain(`href="${LINK}"`);
  expect(html).not.toMatch(/password/iu);
});

test('the sign-in email shows the code instead of linking to it', async () => {
  const html = await render(AccountEmail({ kind: 'code', name: 'Asha', linkOrCode: '482913' }));
  expect(html).toContain('482913');
  expect(html).not.toContain('href="482913"');
});

test('the reset email links to the reset page', async () => {
  const html = await render(AccountEmail({ kind: 'reset', name: 'Asha', linkOrCode: LINK }));
  expect(html).toContain('Reset password');
  expect(html).toContain(`href="${LINK}"`);
});
