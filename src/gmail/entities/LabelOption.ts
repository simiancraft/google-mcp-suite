import { z } from 'zod';

/** The sensitive label to apply to a message or thread. */
export const LabelOption = z
  .enum(['LABEL_OPTION_UNSPECIFIED', 'TRASH', 'SPAM'])
  .describe('The sensitive label option to add.');
