'use client';

import { usePathname } from 'next/navigation';

import { pageHeading } from './nav-links';

export const PageHeading = () => (
  <h1 className="truncate text-lg font-bold">{pageHeading(usePathname())}</h1>
);
