import { and, eq } from 'drizzle-orm';
import { z } from 'zod';

import { friendsProfiles } from '@/db/schema';
import { getFriends } from '@/server/helpers/account';
import { explainIfStillUsed } from '@/server/helpers/still-used';
import { createTRPCRouter, protectedProcedure } from '@/server/trpc';
import { createFriendSchema } from '@/types';

export const friendsRouter = createTRPCRouter({
  getFriends: protectedProcedure
    .meta({
      openapi: {
        method: 'GET',
        path: '/friends',
      },
    })
    .input(z.void())
    .output(
      z.array(
        z.object({
          id: z.string(),
          userId: z.string(),
          name: z.string(),
          createdAt: z.date().nullable(),
        }),
      ),
    )
    .query(({ ctx }) => {
      return getFriends(ctx.db, ctx.user.id);
    }),
  createFriend: protectedProcedure.input(createFriendSchema).mutation(({ ctx, input }) => {
    return ctx.db
      .insert(friendsProfiles)
      .values({
        userId: ctx.user.id,
        ...input,
      })
      .returning({ id: friendsProfiles.id });
  }),
  deleteFriend: protectedProcedure
    .input(z.object({ id: z.string() }))
    .mutation(({ ctx, input }) => {
      return explainIfStillUsed(
        ctx.db
          .delete(friendsProfiles)
          .where(and(eq(friendsProfiles.id, input.id), eq(friendsProfiles.userId, ctx.user.id))),
        'friend',
      );
    }),
  updateFriend: protectedProcedure
    .input(
      z.object({
        id: z.string(),
        createFriendSchema,
      }),
    )
    .mutation(({ ctx, input }) => {
      return ctx.db
        .update(friendsProfiles)
        .set(input.createFriendSchema)
        .where(and(eq(friendsProfiles.id, input.id), eq(friendsProfiles.userId, ctx.user.id)))
        .returning({ id: friendsProfiles.id });
    }),
});
