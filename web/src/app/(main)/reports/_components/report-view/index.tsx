'use client';

import { defineRegistry, JSONUIProvider, Renderer } from '@json-render/react';

import { reportViewCatalog } from './catalog';
import { reportViewComponents } from './components';

import type { Spec } from '@json-render/core';

const { registry } = defineRegistry(reportViewCatalog, {
  components: reportViewComponents,
});

const withRupeeSign = (value: unknown): unknown => {
  if (typeof value === 'string') {
    return value.replaceAll(/\bRs\.? (?=\d)/g, '₹');
  }
  if (Array.isArray(value)) {
    return value.map(withRupeeSign);
  }
  if (typeof value === 'object' && value !== null) {
    return Object.fromEntries(
      Object.entries(value).map(([key, entry]) => [key, withRupeeSign(entry)]),
    );
  }
  return value;
};

export const ReportView = ({ spec, data }: { spec: Spec; data: Record<string, unknown> }) => (
  <JSONUIProvider initialState={withRupeeSign(data) as Record<string, unknown>} registry={registry}>
    <Renderer registry={registry} spec={spec} />
  </JSONUIProvider>
);
