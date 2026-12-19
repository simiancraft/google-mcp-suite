import { slidesOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * The new presentation lands in the account's Drive root. The Slides API has
 * no delete or list: removing a presentation is Drive's `files.delete`,
 * outside this server's surface. Adding a slide to an existing presentation
 * is a `createSlide` request in `presentations.batchUpdate`, not this method.
 */
export const create_presentation = slidesOperation({
  description:
    'Create a new blank presentation with a title; returns the ID and title of the new presentation. This always makes a new presentation; it does not add a slide to an existing one.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: false,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/create',
  schema,
  handler,
});
