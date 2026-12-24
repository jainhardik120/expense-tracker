import {
  Banknote,
  CreditCard,
  DollarSign,
  FileBarChart,
  Inbox,
  LineChart,
  Sheet,
  Target,
} from 'lucide-react';

export const NAV_LINKS = [
  {
    label: 'Dashboard',
    href: '/',
    icon: LineChart,
  },
  {
    label: 'EMIs & recurring',
    href: '/emis',
    icon: CreditCard,
    also: ['/recurring-payments', '/emi-calculator'],
  },
  {
    label: 'Investments',
    href: '/investments',
    icon: DollarSign,
  },
  {
    label: 'Salary & Tax',
    href: '/salary',
    icon: Banknote,
  },
  {
    label: 'Budget',
    href: '/budget',
    icon: Target,
  },
  {
    label: 'Reports',
    href: '/reports',
    icon: FileBarChart,
  },
  {
    label: 'Inbox',
    href: '/inbox',
    icon: Inbox,
  },
  {
    label: 'Statements',
    href: '/statements',
    icon: Sheet,
  },
];

const ACCOUNT_TITLE = 'Account';

export const isNavLinkActive = (link: { href: string; also?: string[] }, pathname: string) =>
  link.href === '/'
    ? pathname === '/'
    : [link.href, ...(link.also ?? [])].some(
        (href) => pathname === href || pathname.startsWith(`${href}/`),
      );

export const pageHeading = (pathname: string) =>
  NAV_LINKS.find((link) => isNavLinkActive(link, pathname))?.label ?? ACCOUNT_TITLE;
