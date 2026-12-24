import type { AppRouter } from '@/server/routers';

import type { inferRouterOutputs } from '@trpc/server';

type ReportSource = inferRouterOutputs<AppRouter>['reports']['getReport'];

export const buildReport = async ({ template, input, branding }: ReportSource) => {
  const { prepareReport, resolveReportTemplate } = await import('@helix-hq/pdf-report');
  const { spec, data } = await prepareReport(resolveReportTemplate(template), { input, branding });
  return { spec, data };
};

export const buildReportPdf = async ({ template, input, branding }: ReportSource) => {
  const [{ resolveReportTemplate }, { renderReportToBlob }] = await Promise.all([
    import('@helix-hq/pdf-report'),
    import('@helix-hq/pdf-report/browser'),
  ]);
  return renderReportToBlob(resolveReportTemplate(template), { input, branding });
};
