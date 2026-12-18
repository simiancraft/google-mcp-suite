import type { docs_v1 } from '@googleapis/docs';
import { narrow } from '../../lib/utils/narrow.js';
import { ParagraphBorder } from '../entities/ParagraphBorder.js';
import { ParagraphStyle } from '../entities/ParagraphStyle.js';
import { DocumentMode, TabStopAlignment } from '../entities/ReadStyle.js';
import { TextStyle } from '../entities/TextStyle.js';

export function projectColor(value?: docs_v1.Schema$OptionalColor) {
  const rgb = value?.color?.rgbColor;
  if (!value) return undefined;
  if (!rgb) return {};
  return {
    color: {
      rgbColor: {
        red: rgb.red ?? undefined,
        green: rgb.green ?? undefined,
        blue: rgb.blue ?? undefined,
      },
    },
  };
}

function projectTarget(target?: docs_v1.Schema$BookmarkLink | docs_v1.Schema$HeadingLink) {
  return target && { id: target.id ?? undefined, tabId: target.tabId ?? undefined };
}

export function projectTextStyle(style?: docs_v1.Schema$TextStyle) {
  if (!style) return undefined;
  const { link, weightedFontFamily: font } = style;
  return {
    bold: style.bold ?? undefined,
    italic: style.italic ?? undefined,
    underline: style.underline ?? undefined,
    smallCaps: style.smallCaps ?? undefined,
    strikethrough: style.strikethrough ?? undefined,
    baselineOffset: narrow(style.baselineOffset, TextStyle.shape.baselineOffset.unwrap().options),
    fontSize: style.fontSize?.magnitude ?? undefined,
    weightedFontFamily: font && {
      fontFamily: font.fontFamily ?? undefined,
      weight: font.weight ?? undefined,
    },
    foregroundColor: projectColor(style.foregroundColor),
    backgroundColor: projectColor(style.backgroundColor),
    link: link && {
      url: link.url ?? undefined,
      tabId: link.tabId ?? undefined,
      bookmarkId: link.bookmarkId ?? undefined,
      headingId: link.headingId ?? undefined,
      bookmark: projectTarget(link.bookmark),
      heading: projectTarget(link.heading),
    },
  };
}

function projectBorder(border?: docs_v1.Schema$ParagraphBorder) {
  return (
    border && {
      color: projectColor(border.color),
      width: border.width?.magnitude ?? undefined,
      padding: border.padding?.magnitude ?? undefined,
      dashStyle: narrow(border.dashStyle, ParagraphBorder.shape.dashStyle.unwrap().options),
    }
  );
}

const fields = ParagraphStyle.shape;
export function projectParagraphStyle(style?: docs_v1.Schema$ParagraphStyle) {
  if (!style) return undefined;
  return {
    namedStyleType: narrow(style.namedStyleType, fields.namedStyleType.unwrap().options),
    alignment: narrow(style.alignment, fields.alignment.unwrap().options),
    direction: narrow(style.direction, fields.direction.unwrap().options),
    spacingMode: narrow(style.spacingMode, fields.spacingMode.unwrap().options),
    headingId: style.headingId ?? undefined,
    lineSpacing: style.lineSpacing ?? undefined,
    keepLinesTogether: style.keepLinesTogether ?? undefined,
    keepWithNext: style.keepWithNext ?? undefined,
    avoidWidowAndOrphan: style.avoidWidowAndOrphan ?? undefined,
    pageBreakBefore: style.pageBreakBefore ?? undefined,
    indentStart: style.indentStart?.magnitude ?? undefined,
    indentEnd: style.indentEnd?.magnitude ?? undefined,
    indentFirstLine: style.indentFirstLine?.magnitude ?? undefined,
    spaceAbove: style.spaceAbove?.magnitude ?? undefined,
    spaceBelow: style.spaceBelow?.magnitude ?? undefined,
    tabStops: style.tabStops?.map((stop) => ({
      alignment: narrow(stop.alignment, TabStopAlignment.options),
      offset: stop.offset?.magnitude ?? undefined,
    })),
    shading: style.shading && { backgroundColor: projectColor(style.shading.backgroundColor) },
    borderBetween: projectBorder(style.borderBetween),
    borderTop: projectBorder(style.borderTop),
    borderBottom: projectBorder(style.borderBottom),
    borderLeft: projectBorder(style.borderLeft),
    borderRight: projectBorder(style.borderRight),
  };
}

export function projectNamedStyles(named?: docs_v1.Schema$NamedStyles) {
  return (
    named && {
      styles: named.styles?.map((style) => ({
        namedStyleType: narrow(style.namedStyleType, fields.namedStyleType.unwrap().options),
        paragraphStyle: projectParagraphStyle(style.paragraphStyle),
        textStyle: projectTextStyle(style.textStyle),
      })),
    }
  );
}

export function projectDocumentStyle(style?: docs_v1.Schema$DocumentStyle) {
  if (!style) return undefined;
  return {
    background: style.background && { color: projectColor(style.background.color) },
    documentFormat: style.documentFormat && {
      documentMode: narrow(style.documentFormat.documentMode, DocumentMode.options),
    },
    pageSize: style.pageSize && {
      height: style.pageSize.height?.magnitude ?? undefined,
      width: style.pageSize.width?.magnitude ?? undefined,
    },
    marginTop: style.marginTop?.magnitude ?? undefined,
    marginBottom: style.marginBottom?.magnitude ?? undefined,
    marginLeft: style.marginLeft?.magnitude ?? undefined,
    marginRight: style.marginRight?.magnitude ?? undefined,
    marginHeader: style.marginHeader?.magnitude ?? undefined,
    marginFooter: style.marginFooter?.magnitude ?? undefined,
    pageNumberStart: style.pageNumberStart ?? undefined,
    flipPageOrientation: style.flipPageOrientation ?? undefined,
    defaultHeaderId: style.defaultHeaderId ?? undefined,
    defaultFooterId: style.defaultFooterId ?? undefined,
    firstPageHeaderId: style.firstPageHeaderId ?? undefined,
    firstPageFooterId: style.firstPageFooterId ?? undefined,
    evenPageHeaderId: style.evenPageHeaderId ?? undefined,
    evenPageFooterId: style.evenPageFooterId ?? undefined,
    useCustomHeaderFooterMargins: style.useCustomHeaderFooterMargins ?? undefined,
    useFirstPageHeaderFooter: style.useFirstPageHeaderFooter ?? undefined,
    useEvenPageHeaderFooter: style.useEvenPageHeaderFooter ?? undefined,
  };
}
