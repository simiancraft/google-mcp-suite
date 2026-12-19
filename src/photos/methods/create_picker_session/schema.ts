import { z } from 'zod';
import { PickingConfig, PickingSession } from '../../entities/PickingSession.js';

export const schema = {
  input: z.strictObject({
    pickingConfig: PickingConfig.optional().describe('Selection settings for this session.'),
  }),
  output: PickingSession,
};
