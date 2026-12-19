import type { calendar_v3 } from '@googleapis/calendar';
import type { z } from 'zod';
import { forGoogle } from '../../../lib/optionality.js';
import { channelRequestBody, projectChannel } from '../../lib/channel.js';
import type { schema } from './schema.js';

export async function handler(
  calendar: calendar_v3.Calendar,
  args: z.infer<typeof schema.input>,
): Promise<z.infer<typeof schema.output>> {
  const { data } = await calendar.calendarList.watch(
    forGoogle({
      minAccessRole: args.minAccessRole,
      showDeleted: args.showDeleted,
      showHidden: args.showHidden,
      showOwnOrganizationOnly: args.showOwnOrganizationOnly,
      requestBody: channelRequestBody(args),
    }),
  );
  return projectChannel(data, args.channelId);
}
