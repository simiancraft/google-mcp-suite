import type { gmail_v1 } from '@googleapis/gmail';
import type { z } from 'zod';
import type { LabelOption } from '../entities/LabelOption.js';

export async function applySensitiveLabel(
  resource: gmail_v1.Resource$Users$Messages | gmail_v1.Resource$Users$Threads,
  id: string,
  option: z.infer<typeof LabelOption>,
) {
  const target = { userId: 'me', id };
  if (option === 'TRASH') {
    await resource.trash(target);
  } else if (option === 'SPAM') {
    await resource.modify({ ...target, requestBody: { addLabelIds: ['SPAM'] } });
  } else {
    throw new Error('labelOption must be TRASH or SPAM.');
  }
  return {};
}
