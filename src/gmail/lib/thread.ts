import type { gmail_v1 } from '@googleapis/gmail';
import type { Thread } from '../entities/Thread.js';
import { projectMessage } from './message.js';

export function projectThread(
  data: gmail_v1.Schema$Thread,
  threadId: string,
  project = projectMessage,
): Thread {
  const id = data.id ?? threadId;
  return {
    id,
    historyId: data.historyId ?? undefined,
    viewUrl: id ? `https://mail.google.com/mail/#all/${encodeURIComponent(id)}` : undefined,
    messageCount: data.messages?.length,
    messages: (data.messages ?? []).map(project),
  };
}
