import { z } from 'zod';
import { DocumentStyle } from './DocumentStyle.js';
import { OptionalColor } from './OptionalColor.js';
import { ParagraphBorder } from './ParagraphBorder.js';
import { ParagraphStyle } from './ParagraphStyle.js';
import { TextStyle } from './TextStyle.js';

// Reads can contain partial properties, read-only fields, and negative indents.
const LinkTarget = z.object({
  id: z.string().optional().describe('The destination bookmark or heading ID.'),
  tabId: z.string().optional().describe('The tab containing the destination.'),
});

const ReadTextStyle = z.object({
  ...TextStyle.shape,
  fontSize: z.number().optional().describe('Font size in points.'),
  weightedFontFamily: z
    .object({
      fontFamily: z.string().optional().describe('The font family.'),
      weight: z.number().optional().describe('The font weight.'),
    })
    .optional()
    .describe('Font family and weight.'),
  link: z
    .object({
      url: z.string().optional().describe('An external URL.'),
      tabId: z.string().optional().describe('The destination tab ID.'),
      bookmarkId: z.string().optional().describe('The destination bookmark ID.'),
      headingId: z.string().optional().describe('The destination heading ID.'),
      bookmark: LinkTarget.optional().describe('A bookmark in a tab.'),
      heading: LinkTarget.optional().describe('A heading in a tab.'),
    })
    .optional()
    .describe('The hyperlink destination.'),
});

const Border = z.object(ParagraphBorder.shape).optional();
export const TabStopAlignment = z.enum(['START', 'CENTER', 'END']);

export const ReadParagraphStyle = z.object({
  ...ParagraphStyle.shape,
  headingId: z.string().optional().describe('The heading ID of this paragraph.'),
  indentFirstLine: z.number().optional().describe('First line indent in points.'),
  indentStart: z.number().optional().describe('Start indent in points.'),
  indentEnd: z.number().optional().describe('End indent in points.'),
  tabStops: z
    .array(
      z.object({
        alignment: TabStopAlignment.optional().describe('Alignment at the tab stop.'),
        offset: z.number().optional().describe('Offset in points from the start margin.'),
      }),
    )
    .optional()
    .describe('Custom tab stops.'),
  borderBetween: Border.describe('Border between adjacent paragraphs.'),
  borderTop: Border.describe('Top border.'),
  borderBottom: Border.describe('Bottom border.'),
  borderLeft: Border.describe('Left border.'),
  borderRight: Border.describe('Right border.'),
  shading: z
    .object({ backgroundColor: OptionalColor.optional().describe('The background color.') })
    .optional()
    .describe('Paragraph shading.'),
});

export const DocumentMode = z.enum(['PAGES', 'PAGELESS']);
export const ReadDocumentStyle = z.object({
  ...DocumentStyle.shape,
  background: z
    .object({ color: OptionalColor.optional().describe('The background color.') })
    .optional()
    .describe('Document background.'),
  pageSize: DocumentStyle.shape.pageSize
    .unwrap()
    .partial()
    .optional()
    .describe('Page dimensions in points.'),
  documentFormat: z
    .object({ documentMode: DocumentMode.optional().describe('Whether the document has pages.') })
    .optional()
    .describe('Document format.'),
  defaultHeaderId: z.string().optional().describe('Default header ID.'),
  defaultFooterId: z.string().optional().describe('Default footer ID.'),
  firstPageHeaderId: z.string().optional().describe('First page header ID.'),
  firstPageFooterId: z.string().optional().describe('First page footer ID.'),
  evenPageHeaderId: z.string().optional().describe('Even page header ID.'),
  evenPageFooterId: z.string().optional().describe('Even page footer ID.'),
  useCustomHeaderFooterMargins: z
    .boolean()
    .optional()
    .describe('Whether header and footer margins are customized.'),
});

/** @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#NamedStyles */
export const NamedStyles = z.object({
  styles: z
    .array(
      z.object({
        namedStyleType: ParagraphStyle.shape.namedStyleType,
        paragraphStyle: ReadParagraphStyle.optional().describe(
          'Paragraph properties of this named style.',
        ),
        textStyle: ReadTextStyle.optional().describe('Character properties of this named style.'),
      }),
    )
    .optional()
    .describe('Named style definitions in API order.'),
});

/** @see https://developers.google.com/workspace/docs/api/reference/rest/v1/documents#TextRun */
export const TextRun = z.object({
  startIndex: z.number().int().optional().describe('Inclusive UTF-16 start index.'),
  endIndex: z.number().int().optional().describe('Exclusive UTF-16 end index.'),
  content: z.string().describe('The text of this run.'),
  textStyle: ReadTextStyle.optional().describe('Character properties supplied for this run.'),
});
