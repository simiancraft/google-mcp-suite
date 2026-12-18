import { z } from 'zod';
import { TOOL_FILE_FIELDS } from '../lib/file.js';

export const metadataOptions = z
  .strictObject({
    excludeContentSnippets: z
      .boolean()
      .optional()
      .describe('Exclude snippets. Drive REST never returns snippets.'),
    snippetVerbosity: z
      .enum(['UNSPECIFIED', 'BRIEF', 'MEDIUM', 'DETAILED', 'MAX_ALLOWED'])
      .optional()
      .describe(
        'Hosted snippet size (default DETAILED). Cannot be set when excludeContentSnippets is true. Drive REST returns no snippets.',
      ),
    includeExternalityState: z
      .boolean()
      .optional()
      .describe(
        'Request externalityState (default false). Drive REST does not expose this classification.',
      ),
  })
  .refine((args) => !args.excludeContentSnippets || args.snippetVerbosity === undefined, {
    path: ['snippetVerbosity'],
    message: 'Omit snippetVerbosity when excludeContentSnippets is true.',
  });

export const includeRichMetadata = z
  .boolean()
  .optional()
  .describe(
    'Include the owner name and last editor name and email when available (default false). Hosted-only metadata is omitted.',
  );

export function metadataFields(rich = false): string {
  if (!rich) return TOOL_FILE_FIELDS;
  return (
    TOOL_FILE_FIELDS.replace('owners(emailAddress)', 'owners(emailAddress,displayName)') +
    ',lastModifyingUser(displayName,emailAddress)'
  );
}
