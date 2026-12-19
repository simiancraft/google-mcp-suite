import type { docs_v1 } from '@googleapis/docs';
import type { CommentThread } from '../entities/CommentThread.js';
import type { Post } from '../entities/Post.js';
import type { PostAuthor } from '../entities/PostAuthor.js';

function projectPostAuthor(value: docs_v1.Schema$PostAuthor): PostAuthor {
  return {
    user: value.user ?? undefined,
    displayName: value.displayName ?? undefined,
    anonymous: value.anonymous ?? undefined,
    me: value.me ?? undefined,
  };
}

export function projectPost(value: docs_v1.Schema$Post): Post {
  return {
    postId: value.postId ?? undefined,
    content: value.content ?? undefined,
    contentHtml: value.contentHtml ?? undefined,
    author: value.author && projectPostAuthor(value.author),
    deleted: value.deleted ?? undefined,
    assigneeEmail: value.assigneeEmail ?? undefined,
    commentAction: value.commentAction ?? undefined,
    suggestionAction: value.suggestionAction ?? undefined,
    createTime: value.createTime ?? undefined,
    updateTime: value.updateTime ?? undefined,
    fromCopiedDocument: value.fromCopiedDocument ?? undefined,
    fromDocumentComparison: value.fromDocumentComparison ?? undefined,
    fromImportedDocument: value.fromImportedDocument ?? undefined,
  };
}

export function projectCommentThread(value: docs_v1.Schema$CommentThread): CommentThread {
  return {
    commentId: value.commentId ?? undefined,
    anchorId: value.anchorId ?? undefined,
    status: value.status ?? undefined,
    plainTextQuote: value.plainTextQuote ?? undefined,
    headPost: value.headPost && projectPost(value.headPost),
    replies: value.replies?.map(projectPost) ?? [],
  };
}
