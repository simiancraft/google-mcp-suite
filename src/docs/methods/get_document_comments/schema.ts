import { z } from 'zod';
import { CommentThread } from '../../entities/CommentThread.js';

const CommentAnchor = z.object({
  anchorId: z.string().optional().describe('The ID of the comment anchor.'),
  ranges: z
    .array(
      z.object({
        tabId: z.string().optional().describe('The tab containing the range.'),
        segmentId: z
          .string()
          .optional()
          .describe('Header, footer, or footnote ID. Empty for the body.'),
        startIndex: z.number().int().optional().describe('Inclusive start in UTF-16 code units.'),
        endIndex: z.number().int().optional().describe('Exclusive end in UTF-16 code units.'),
      }),
    )
    .describe('All ranges tied to this anchor.'),
});

export const schema = {
  input: z.strictObject({
    documentId: z.string().min(1).describe('The ID of the document to read.'),
    commentsViewMode: z
      .enum([
        'COMMENTS_VIEW_MODE_OMITTED',
        'COMMENTS_VIEW_MODE_INCLUDED',
        'COMMENTS_VIEW_MODE_DEFAULT_FOR_CURRENT_ACCESS',
      ])
      .optional()
      .describe(
        'Omit comments (default), include them with inline suggestions, or use the default for your access level.',
      ),
    suggestionsViewMode: z
      .enum([
        'DEFAULT_FOR_CURRENT_ACCESS',
        'SUGGESTIONS_INLINE',
        'PREVIEW_SUGGESTIONS_ACCEPTED',
        'PREVIEW_WITHOUT_SUGGESTIONS',
      ])
      .optional()
      .describe(
        'INCLUDED requires inline suggestions and selects them automatically. Previews require omitted comments.',
      ),
  }),
  output: z.object({
    documentId: z.string().describe('The ID of the document.'),
    comments: z
      .array(CommentThread)
      .describe('Comment threads in Docs order. Threads may share an anchorId.'),
    tabs: z
      .array(
        z.object({
          tabId: z.string().optional().describe('The ID of this tab.'),
          commentAnchors: z
            .record(z.string(), CommentAnchor)
            .describe('Comment anchors keyed by anchor ID.'),
        }),
      )
      .describe('All tabs in depth-first order, including child tabs.'),
  }),
};
