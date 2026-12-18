import { z } from 'zod';

export const schema = {
  input: z.strictObject({
    fileId: z.string().describe('The ID of the file containing the thread.'),
    commentId: z.string().describe('The ID of the initial comment in the thread.'),
    operation: z
      .enum(['OPERATION_UNSPECIFIED', 'RESOLVE', 'REOPEN'])
      .refine((value) => value !== 'OPERATION_UNSPECIFIED', 'Choose RESOLVE or REOPEN.')
      .describe('Use RESOLVE to close the thread or REOPEN to resume it.'),
  }),
  output: z.strictObject({}),
};
