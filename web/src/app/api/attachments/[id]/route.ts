import { auth } from '@/lib/auth';
import { db } from '@/lib/db';
import { readAttachmentObject } from '@/server/helpers/attachments/storage';
import { getAttachment } from '@/server/helpers/attachments/store';

export const runtime = 'nodejs';

export const GET = async (request: Request, context: RouteContext<'/api/attachments/[id]'>) => {
  const session = await auth.api.getSession({ headers: request.headers });
  if (session === null) {
    return new Response('Unauthorized', { status: 401 });
  }
  const { id } = await context.params;
  const attachment = await getAttachment(db, session.user.id, id);
  if (attachment === null) {
    return new Response('Not found', { status: 404 });
  }
  const body = await readAttachmentObject(attachment.objectKey);
  return new Response(new Uint8Array(body), {
    headers: {
      'content-type': attachment.mimeType,
      'content-disposition': `inline; filename="${encodeURIComponent(attachment.fileName)}"`,
      'cache-control': 'private, max-age=3600',
    },
  });
};
