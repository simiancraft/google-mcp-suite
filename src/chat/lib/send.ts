import type { chat_v1 } from '@googleapis/chat';
import type { z } from 'zod';
import { forGoogle } from '../../lib/optionality.js';
import type { Citation } from '../entities/Citation.js';
import type { CitedSource } from '../entities/CitedSource.js';

const MAX_MENTIONS = 10;
const MAX_CITATIONS = 20;
const MAX_CITED_SOURCES = 50;

// The published send contract prohibits mentioning everyone, "using @all or an HTML tag with
// users/all", and caps mentions at 10. REST accepts both tag spellings, so refuse here, before
// anything is sent. The lookaheads keep a longer name (users/allison@example.com, @all-hands,
// me@all.example) from reading as everyone.
const EVERYONE = /<users\/all>|<chat-user\b[^>]*users\/all(?![\w.@+-])|(?<![\w@])@all(?![\w-])/i;

export function assertMentions(messageText: string) {
  if (EVERYONE.test(messageText)) throw new Error('messageText must not mention all users');
  const mentions = messageText.match(/<chat-user\b|<users\/[^>\s]+>/gi) ?? [];
  if (mentions.length > MAX_MENTIONS)
    throw new Error(`messageText allows at most ${MAX_MENTIONS} mentions`);
}

function citedSource(source: z.infer<typeof CitedSource>): chat_v1.Schema$CitedSource {
  const { title, url, snippet, imageUrl, footer } = source;
  return forGoogle({
    title,
    uri: url,
    snippet:
      snippet === undefined && imageUrl === undefined
        ? undefined
        : forGoogle({
            text: snippet,
            imagePreview: imageUrl === undefined ? undefined : { imageUri: imageUrl },
          }),
    footer: footer === undefined ? undefined : { text: footer },
  });
}

/** Map the published citation inputs onto Message.elements, or nothing when none are given. */
export function messageElements(
  inlineCitations: z.infer<typeof Citation>[] = [],
  footerCitedSources: z.infer<typeof CitedSource>[] = [],
): chat_v1.Schema$Elements | undefined {
  if (inlineCitations.length > MAX_CITATIONS)
    throw new Error(`inlineCitations allows at most ${MAX_CITATIONS} citations`);
  const ids = inlineCitations.map(({ id }) => id);
  if (new Set(ids).size !== ids.length)
    throw new Error('inlineCitations ids must be unique in the message');
  const sources =
    footerCitedSources.length +
    inlineCitations.reduce((total, { citedSources }) => total + citedSources.length, 0);
  if (sources > MAX_CITED_SOURCES)
    throw new Error(
      `inlineCitations and footerCitedSources allow at most ${MAX_CITED_SOURCES} cited sources in total`,
    );
  if (sources === 0) return undefined;
  return forGoogle({
    citations: inlineCitations.length
      ? inlineCitations.map(({ id, citedSources }) => ({
          id,
          citedSources: citedSources.map(citedSource),
        }))
      : undefined,
    citedSources: footerCitedSources.length ? footerCitedSources.map(citedSource) : undefined,
  });
}
