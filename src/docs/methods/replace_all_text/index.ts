import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * One ReplaceAllTextRequest applied via `documents.batchUpdate` (the curated
 * subset; issue #35). Destructive: the matched text is gone and the API has
 * no undo. Not idempotent: when the replacement reintroduces the match
 * (replace `a` with `aa`), every repeat grows the document, so the hint
 * cannot promise repeat-safety for all arguments.
 */
export const replace_all_text = docsOperation({
  description:
    'Irreversibly replace all matches of a literal substring or regular expression and return the number of occurrences changed. Use tabsCriteria.tabIds to limit the request to specific tabs. The default is all tabs.',
  annotations: {
    readOnlyHint: false,
    destructiveHint: true,
    idempotentHint: false,
    openWorldHint: false,
  },
  source:
    'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/request#ReplaceAllTextRequest',
  schema,
  handler,
});
