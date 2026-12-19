import type { docs_v1 } from '@googleapis/docs';
import { forGoogle } from '../../lib/optionality.js';
import type { ParagraphBorder } from '../entities/ParagraphBorder.js';
import type { ParagraphStyle } from '../entities/ParagraphStyle.js';
import type { TextStyle } from '../entities/TextStyle.js';
import { optionalColor } from './color.js';
import { pt } from './dimension.js';

/** Build the wire border: widths and paddings become PT Dimensions. */
function border(b: ParagraphBorder | undefined): docs_v1.Schema$ParagraphBorder | undefined {
  return b === undefined
    ? undefined
    : forGoogle({
        ...b,
        color: optionalColor(b.color),
        width: pt(b.width),
        padding: pt(b.padding),
      });
}

export function toParagraphStyle(paragraphStyle: ParagraphStyle): docs_v1.Schema$ParagraphStyle {
  return forGoogle({
    ...paragraphStyle,
    spaceAbove: pt(paragraphStyle.spaceAbove),
    spaceBelow: pt(paragraphStyle.spaceBelow),
    indentFirstLine: pt(paragraphStyle.indentFirstLine),
    indentStart: pt(paragraphStyle.indentStart),
    indentEnd: pt(paragraphStyle.indentEnd),
    borderBetween: border(paragraphStyle.borderBetween),
    borderTop: border(paragraphStyle.borderTop),
    borderBottom: border(paragraphStyle.borderBottom),
    borderLeft: border(paragraphStyle.borderLeft),
    borderRight: border(paragraphStyle.borderRight),
    shading:
      paragraphStyle.shading === undefined
        ? undefined
        : forGoogle({ backgroundColor: optionalColor(paragraphStyle.shading.backgroundColor) }),
  });
}

export function toTextStyle(textStyle: TextStyle): docs_v1.Schema$TextStyle {
  return forGoogle({
    ...textStyle,
    fontSize: pt(textStyle.fontSize),
    foregroundColor: optionalColor(textStyle.foregroundColor),
    backgroundColor: optionalColor(textStyle.backgroundColor),
    weightedFontFamily:
      textStyle.weightedFontFamily === undefined
        ? undefined
        : forGoogle(textStyle.weightedFontFamily),
  });
}
