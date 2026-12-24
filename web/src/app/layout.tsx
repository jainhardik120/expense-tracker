import { Geist, Geist_Mono } from 'next/font/google';

import './globals.css';

import { NuqsAdapter } from 'nuqs/adapters/next/app';

import { ThemeProvider } from '@/components/theme-provider';
import NextTopLoader from '@/components/top-loader';
import { Toaster } from '@/components/ui/sonner';
import { PostHogProvider } from '@/providers/posthog-provider';
import { TRPCReactProvider } from '@/server/react';

import type { Metadata } from 'next';

const geistSans = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
});

export const metadata: Metadata = {
  title: { default: 'Expense Tracker', template: '%s | Expense Tracker' },
  description:
    'Track expenses, shared costs, self transfers, balances, and bank SMS alerts in one place.',
};
export const viewport = {
  themeColor: '#000000',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" suppressHydrationWarning>
      <body className={`${geistSans.variable} ${geistMono.variable} antialiased`}>
        <PostHogProvider>
          <NuqsAdapter>
            <ThemeProvider
              attribute="class"
              defaultTheme="system"
              disableTransitionOnChange
              enableSystem
            >
              <NextTopLoader />
              <TRPCReactProvider>{children}</TRPCReactProvider>
              <Toaster mobileOffset={8} offset={8} position="top-center" />
            </ThemeProvider>
          </NuqsAdapter>
        </PostHogProvider>
      </body>
    </html>
  );
}
