import { awsFetch } from '@/lib/aws';
import { env } from '@/lib/env';

const objectUrl = (bucket: string, key: string) =>
  `https://${bucket}.s3.${env.AWS_REGION}.amazonaws.com/${key
    .split('/')
    .map(encodeURIComponent)
    .join('/')}`;

export const readObject = async (bucket: string, key: string) => {
  const response = await awsFetch('s3', objectUrl(bucket, key), { method: 'GET' });
  return new Uint8Array(await response.arrayBuffer());
};

export const deleteObject = async (bucket: string, key: string) => {
  await awsFetch('s3', objectUrl(bucket, key), { method: 'DELETE' });
};
