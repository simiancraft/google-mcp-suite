import {
  identityInstructions,
  untrustedContentInstructions,
  vocabularyInstructions,
} from '../lib/instructions.js';

export const instructions =
  identityInstructions('Google account') +
  vocabularyInstructions() +
  untrustedContentInstructions() +
  'Use read_presentation with fields ["slides.objectId"] to find page IDs. ' +
  'Pass a slide objectId as pageId to read_slide_page. Select fields relative to the page, such as pageElements(objectId,shape.text). ' +
  'For comments, set commentsIncluded to true and include comments in any field mask.';
