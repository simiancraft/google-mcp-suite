import { z } from 'zod';
import { WriteControl } from '../../entities/WriteControl.js';

// A protobuf Struct crosses the MCP wire as a plain JSON object; its keys are
// the request or reply kind, so it stays open where every other input is strict.
const struct = z.record(z.string(), z.unknown());

export const schema = {
  input: z.strictObject({
    presentationId: z.string().describe('The ID of the presentation to update.'),
    requests: z
      .array(struct)
      .describe(
        'A list of batchUpdate requests, using the schema and semantics documented at https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/request',
      ),
    writeControl: WriteControl.optional().describe(
      'Provides control over how write requests are executed.',
    ),
  }),
  output: z.object({
    replies: z
      .array(struct)
      .describe(
        'A set of batchUpdate responses, using the schema and semantics documented at https://developers.google.com/workspace/slides/api/reference/rest/v1/presentations/response',
      ),
  }),
};
