import type { docs_v1 } from '@googleapis/docs';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { applyUpdate } from '../../lib/batch.js';
import { projectPost } from '../../lib/comment.js';
import type { schema } from './schema.js';

export async function handler(
  docs: docs_v1.Docs,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { reply, ...receipt } = await applyUpdate(docs, args, {
    addCommentReply: forGoogle({
      commentId: args.commentId,
      suggestionId: args.suggestionId,
      post: forGoogle({
        content: args.post.content,
        commentAction: args.post.commentAction,
        assigneeEmail: args.post.assigneeEmail,
      }),
    }),
  });
  const post = reply?.addCommentReply?.post;
  return post ? { ...receipt, post: projectPost(post) } : receipt;
}
