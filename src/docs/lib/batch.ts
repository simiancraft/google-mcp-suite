import type { docs_v1 } from '@googleapis/docs';
import { forGoogle } from '../../lib/optionality.js';
import type { BatchUpdateInput } from '../entities/BatchUpdateInput.js';
import type { CommentReceipt } from '../entities/CommentReceipt.js';

/**
 * Apply exactly one update request via `documents.batchUpdate` for each
 * editing operation. Replies map 1:1 with requests, so
 * exactly one request means exactly one reply; surfacing it here keeps the
 * `[0]` next to the invariant it depends on. Also returns the identity every
 * write reports: the document id and, when Google supplies one, the
 * post-write revision. Suggestion outcomes use the same request index as replies.
 * Only comment writes report the batch's comment state, even without a reply.
 */
export async function applyUpdate(
  docs: docs_v1.Docs,
  { documentId, writeControl }: BatchUpdateInput,
  request: docs_v1.Schema$Request,
): Promise<
  CommentReceipt & {
    reply: docs_v1.Schema$Response | undefined;
  }
> {
  const { data } = await docs.documents.batchUpdate({
    documentId,
    requestBody: {
      requests: [request],
      ...(writeControl && { writeControl: forGoogle(writeControl) }),
    },
  });
  const outcome = data.suggestionResponses?.[0];
  return {
    ...((request.insertComment ||
      request.addCommentReply ||
      request.updateCommentPost ||
      request.deleteCommentReply ||
      request.deleteComment) &&
      data.commentUpdateState != null && {
        commentUpdateState: data.commentUpdateState,
      }),
    reply: data.replies?.[0],
    ...(outcome && {
      suggestionResponse: {
        createdSuggestionIds: outcome.createdSuggestionIds ?? undefined,
        updatedSummarySuggestionIds: outcome.updatedSummarySuggestionIds ?? undefined,
        deletedSuggestionIds: outcome.deletedSuggestionIds ?? undefined,
        acceptedSuggestionIds: outcome.acceptedSuggestionIds ?? undefined,
        rejectedSuggestionIds: outcome.rejectedSuggestionIds ?? undefined,
      },
    }),
    documentId: data.documentId ?? documentId,
    revisionId: data.writeControl?.requiredRevisionId ?? undefined,
  };
}
