import type { z } from 'zod';
import type { SearchParameters } from '../entities/SearchParameters.js';

function alternatives(terms: string[]) {
  return terms.length > 1 ? `(${terms.join(' OR ')})` : terms[0];
}

export function searchFilter(p: z.infer<typeof SearchParameters>) {
  const sender = p.sender?.startsWith('users/') ? p.sender : `users/${p.sender}`;
  const terms = [
    ...(p.keywords ?? []).map((word) => JSON.stringify(word)),
    p.conversationId && `space.name = ${JSON.stringify(p.conversationId)}`,
    p.sender && `sender.name = ${JSON.stringify(sender)}`,
    p.isUnread && 'is_unread()',
    p.hasLink && 'has_link()',
    p.startTime && `create_time >= ${JSON.stringify(p.startTime)}`,
    p.endTime && `create_time < ${JSON.stringify(p.endTime)}`,
    p.mentionsMe && 'annotations.user_mentions.user.name:users/me',
    alternatives(
      (p.spaceDisplayNames ?? []).map((name) => `space.display_name:${JSON.stringify(name)}`),
    ),
    alternatives(
      (p.conversationTypes ?? []).map(
        (type) => `space.space_type = "${type === 'NAMED_SPACE' ? 'SPACE' : type}"`,
      ),
    ),
    p.hasAttachment && 'attachment:*',
  ];
  // REST requires a nonempty filter even for a request for recent messages.
  const filter = terms.filter(Boolean).join(' AND ') || 'create_time >= "1970-01-01T00:00:00Z"';
  if (Array.from(filter).length > 1000)
    throw new Error('Chat search filter exceeds 1000 characters');
  return filter;
}

// REST includes the start instant. Compare offsets and retain sub-millisecond precision.
export function sameInstant(a: string, b: string) {
  const fraction = (time: string) => (time.match(/\.(\d+)/)?.[1] ?? '').padEnd(9, '0');
  return Date.parse(a) === Date.parse(b) && fraction(a) === fraction(b);
}
