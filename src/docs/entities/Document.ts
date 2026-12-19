import { z } from 'zod';
import { DropdownDefinition } from './DropdownDefinition.js';
import { InlineObject, PositionedObject } from './ReadObject.js';
import { NamedStyles, ReadDocumentStyle } from './ReadStyle.js';
import { StructuralElement } from './StructuralElement.js';

/**
 * The content of one header, footer, or footnote segment: the same
 * structural-element shape as the document body, so segment text is
 * targetable exactly like body text (with the segment's id as `segmentId`,
 * and indices starting at 0). An output-only wrapper over the REST Header,
 * Footer, and Footnote (whose id lives in the map key).
 *
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#Header
 */
export const SegmentContent = z.object({
  content: z
    .array(StructuralElement)
    .describe(
      "The segment's structural elements, in order; indices are relative to the segment and start at 0.",
    ),
});

export type SegmentContent = z.infer<typeof SegmentContent>;

/** Indexed body and segments shared by the first-tab view and each DocumentTab. */
const DocumentContent = z.object({
  documentStyle: ReadDocumentStyle.optional().describe('Page and layout properties for this tab.'),
  namedStyles: NamedStyles.optional().describe('Named styles defined for this tab.'),
  inlineObjects: z
    .record(z.string(), InlineObject)
    .optional()
    .describe('Inline objects keyed by ID in this tab.'),
  positionedObjects: z
    .record(z.string(), PositionedObject)
    .optional()
    .describe('Positioned objects keyed by ID in this tab.'),
  dropdownDefinitions: z
    .record(z.string(), DropdownDefinition)
    .optional()
    .describe('Dropdown definitions keyed by ID when includeTabsContent is true.'),
  content: z
    .array(StructuralElement)
    .optional()
    .describe("The body's structural elements, in document order."),
  headers: z
    .record(z.string(), SegmentContent)
    .optional()
    .describe(
      'The headers in the document, keyed by headerId: the key is the segmentId that insert_text and the styling ranges take to write into that header. Absent when the document has none.',
    ),
  footers: z
    .record(z.string(), SegmentContent)
    .optional()
    .describe(
      'The footers in the document, keyed by footerId: the key is the segmentId that insert_text and the styling ranges take to write into that footer. Absent when the document has none.',
    ),
  footnotes: z
    .record(z.string(), SegmentContent)
    .optional()
    .describe(
      'The footnotes in the document, keyed by footnoteId: the key is the segmentId that insert_text and the styling ranges take to write into that footnote. Absent when the document has none.',
    ),
});

export type DocumentContent = z.infer<typeof DocumentContent>;

/** A tab and its descendants in document order.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#Tab
 */
export type Tab = {
  tabId?: string | undefined;
  title?: string | undefined;
  documentTab?: DocumentContent | undefined;
  childTabs?: Tab[] | undefined;
};

const Tab: z.ZodType<Tab> = z.object({
  tabId: z.string().optional().describe('The ID of this tab.'),
  title: z.string().optional().describe('The title of this tab.'),
  documentTab: DocumentContent.optional().describe('Body and segments indexed within this tab.'),
  childTabs: z
    .lazy(() => z.array(Tab))
    .optional()
    .describe('Child tabs in display order.'),
});

/**
 * Document identity and revision with first-tab content or the full tab tree.
 * @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#Document
 */
export const Document = z.object({
  documentId: z.string().describe('The ID of the document.'),
  title: z.string().optional().describe('The title of the document.'),
  revisionId: z
    .string()
    .optional()
    .describe('The revision ID of the document; changes with every edit.'),
  ...DocumentContent.shape,
  tabs: z
    .array(Tab)
    .optional()
    .describe('Top-level tabs in display order when includeTabsContent is true.'),
});

export type Document = z.infer<typeof Document>;
