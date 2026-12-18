import { z } from 'zod';
import { PickingSession } from '../../entities/PickingSession.js';

export const schema = {
  input: z.strictObject({
    sessionId: z
      .string()
      .min(1)
      .regex(/^(?!\.{1,2}$).+$/)
      .describe('The id returned by create_picker_session.'),
  }),
  output: PickingSession,
};
