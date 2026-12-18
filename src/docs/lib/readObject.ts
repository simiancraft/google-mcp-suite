import type { docs_v1 } from '@googleapis/docs';
import { narrow } from '../../lib/utils/narrow.js';
import { ParagraphBorder } from '../entities/ParagraphBorder.js';
import { BorderState, ObjectLayout } from '../entities/ReadObject.js';
import { projectColor } from './readStyle.js';

function projectEmbeddedObject(value?: docs_v1.Schema$EmbeddedObject) {
  if (!value) return undefined;
  const {
    imageProperties: image,
    embeddedObjectBorder: border,
    linkedContentReference: link,
    size,
  } = value;
  const crop = image?.cropProperties;
  const chart = link?.sheetsChartReference;
  return {
    title: value.title ?? undefined,
    description: value.description ?? undefined,
    embeddedDrawingProperties: value.embeddedDrawingProperties && {},
    linkedContentReference: link && {
      sheetsChartReference: chart && {
        spreadsheetId: chart.spreadsheetId ?? undefined,
        chartId: chart.chartId ?? undefined,
      },
    },
    size: size && {
      width: size.width?.magnitude ?? undefined,
      height: size.height?.magnitude ?? undefined,
    },
    marginTop: value.marginTop?.magnitude ?? undefined,
    marginBottom: value.marginBottom?.magnitude ?? undefined,
    marginLeft: value.marginLeft?.magnitude ?? undefined,
    marginRight: value.marginRight?.magnitude ?? undefined,
    embeddedObjectBorder: border && {
      color: projectColor(border.color),
      width: border.width?.magnitude ?? undefined,
      dashStyle: narrow(border.dashStyle, ParagraphBorder.shape.dashStyle.unwrap().options),
      propertyState: narrow(border.propertyState, BorderState.options),
    },
    imageProperties: image && {
      contentUri: image.contentUri ?? undefined,
      sourceUri: image.sourceUri ?? undefined,
      angle: image.angle ?? undefined,
      brightness: image.brightness ?? undefined,
      contrast: image.contrast ?? undefined,
      transparency: image.transparency ?? undefined,
      cropProperties: crop && {
        angle: crop.angle ?? undefined,
        offsetTop: crop.offsetTop ?? undefined,
        offsetBottom: crop.offsetBottom ?? undefined,
        offsetLeft: crop.offsetLeft ?? undefined,
        offsetRight: crop.offsetRight ?? undefined,
      },
    },
  };
}

export function projectInlineObject({
  objectId,
  inlineObjectProperties: properties,
}: docs_v1.Schema$InlineObject) {
  return {
    objectId: objectId ?? undefined,
    inlineObjectProperties: properties && {
      embeddedObject: projectEmbeddedObject(properties.embeddedObject),
    },
  };
}

export function projectPositionedObject({
  objectId,
  positionedObjectProperties: properties,
}: docs_v1.Schema$PositionedObject) {
  const position = properties?.positioning;
  return {
    objectId: objectId ?? undefined,
    positionedObjectProperties: properties && {
      embeddedObject: projectEmbeddedObject(properties.embeddedObject),
      positioning: position && {
        layout: narrow(position.layout, ObjectLayout.options),
        leftOffset: position.leftOffset?.magnitude ?? undefined,
        topOffset: position.topOffset?.magnitude ?? undefined,
      },
    },
  };
}
