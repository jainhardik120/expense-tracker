import { AwsClient } from 'aws4fetch';

import { env } from '@/lib/env';

const REQUEST_TIMEOUT_MS = 30_000;

export const awsFetch = async (
  service: 's3' | 'ses',
  url: string,
  init: { method: string; headers?: Record<string, string>; body?: string },
) => {
  const client = new AwsClient({
    accessKeyId: env.AWS_ACCESS_KEY_ID,
    secretAccessKey: env.AWS_SECRET_ACCESS_KEY,
    region: env.AWS_REGION,
    service,
  });
  const response = await client.fetch(url, {
    ...init,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
  if (!response.ok) {
    throw new Error(`AWS ${service} answered ${response.status}: ${await response.text()}`);
  }
  return response;
};
