import {
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';

import { config } from '@/lib/aws-config';
import { env } from '@/lib/env';

const CONNECTION_TIMEOUT_MS = 5000;
const REQUEST_TIMEOUT_MS = 30_000;

const s3 = new S3Client({
  ...config,
  requestHandler: { connectionTimeout: CONNECTION_TIMEOUT_MS, requestTimeout: REQUEST_TIMEOUT_MS },
});

const bucket = () => {
  if (env.ATTACHMENTS_BUCKET === undefined) {
    throw new Error('Attachments are not configured on this server');
  }
  return env.ATTACHMENTS_BUCKET;
};

export const attachmentKey = (userId: string, id: string) => `attachments/${userId}/${id}`;

export const putAttachment = (key: string, body: Uint8Array, mimeType: string) =>
  s3.send(
    new PutObjectCommand({
      Bucket: bucket(),
      Key: key,
      Body: body,
      ContentType: mimeType,
      ServerSideEncryption: 'AES256',
    }),
  );

export const readAttachmentObject = async (key: string) => {
  const object = await s3.send(new GetObjectCommand({ Bucket: bucket(), Key: key }));
  if (object.Body === undefined) {
    throw new Error(`Attachment ${key} has no body`);
  }
  return object.Body.transformToByteArray();
};

export const deleteAttachmentObject = (key: string) =>
  s3.send(new DeleteObjectCommand({ Bucket: bucket(), Key: key }));
