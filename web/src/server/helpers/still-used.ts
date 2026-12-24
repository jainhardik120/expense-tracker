import { TRPCError } from '@trpc/server';

import { messagesOf } from '@/db/atomic';

const STILL_USED = 'FOREIGN KEY constraint failed';

export const explainIfStillUsed = async <T>(remove: PromiseLike<T>, kind: string): Promise<T> => {
  try {
    return await remove;
  } catch (error) {
    if (messagesOf(error).includes(STILL_USED)) {
      throw new TRPCError({
        code: 'CONFLICT',
        message: `This ${kind} still has statements. Move or delete them first.`,
      });
    }
    throw error;
  }
};
