import { docsOperation } from '../../operation.js';
import { handler } from './handler.js';
import { schema } from './schema.js';

/**
 * Text-with-indices by design: the projection carries the body's blocks as
 * text plus UTF-16 index ranges, which is what edit targeting needs, and the
 * header, footer, and footnote segments keyed by the segmentId writes
 * address them with. The selected view affects the returned text and
 * indices. Dropdown definitions include their suggested changes.
 */
export const get_document = docsOperation({
  description:
    'Get a document by id: its title, revision, body as text blocks with UTF-16 index ranges, and its headers, footers, and footnotes keyed by the segmentId that addresses them. Read document and named styles, paragraph formatting, and indexed text runs with their styles. Resolve paragraph inlineObjectElements and positionedObjectIds in the same tab’s inlineObjects and positionedObjects maps. Set includeTabsContent to true for the full tab tree with per-tab indices and dropdownDefinitions keyed by ID. The default reads the first tab. Set suggestionsViewMode to SUGGESTIONS_INLINE for edit indices. Preview indices can differ.',
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  source: 'https://developers.google.com/workspace/docs/api/reference/rest/v1/documents/get',
  schema,
  handler,
});
